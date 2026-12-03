//! A narrow local Claude Code print-mode transport. Chat is not a PTY and
//! cannot synthesize approvals or type into an interactive terminal.
use std::{collections::HashMap, io, path::Path, process::Stdio, time::Duration};

use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use tokio::{
    io::{AsyncRead, AsyncReadExt, AsyncWriteExt},
    process::Command,
};

#[cfg(feature = "desktop")]
const MAX_PROMPT_BYTES: usize = 24 * 1024;
const MAX_STDOUT: usize = 512 * 1024;
const MAX_STDERR: usize = 32 * 1024;
#[cfg(feature = "desktop")]
const TURN_TIMEOUT: Duration = Duration::from_secs(180);
const RESTRICTED_SETTINGS: &str = r#"{
  "disableAllHooks": true,
  "permissions": {
    "deny": [
      "Read(./**/.env)", "Read(./**/.env.*)", "Read(./**/*.env)",
      "Read(./**/.npmrc)", "Read(./**/.netrc)",
      "Read(./**/*.pem)", "Read(./**/*.key)", "Read(./**/*.p12)", "Read(./**/*.pfx)",
      "Read(./**/.git)", "Read(./**/.git/**)", "Read(./**/.ssh/**)", "Read(./**/.aws/**)",
      "Read(./**/secrets/**)", "Read(./**/credentials.json)", "Read(./**/secrets.json)",
      "mcp__*", "Bash", "Edit", "Write", "WebFetch", "WebSearch", "Agent", "NotebookEdit"
    ]
  }
}"#;

#[derive(Default)]
struct ChatSession {
    provider_by_branch: HashMap<String, String>,
    busy: bool,
}

#[derive(Default)]
pub(crate) struct ChatSessions(Mutex<HashMap<String, ChatSession>>);

struct TurnGuard<'a> {
    sessions: &'a ChatSessions,
    worktree: String,
    branch: String,
    previous_id: Option<String>,
}

impl ChatSessions {
    fn start(&self, worktree: String, branch: &str) -> Result<TurnGuard<'_>, String> {
        let mut sessions = self.0.lock();
        let session = sessions.entry(worktree.clone()).or_default();
        if session.busy {
            return Err("Claude is already answering in this worktree.".into());
        }
        session.busy = true;
        let guard = TurnGuard {
            sessions: self,
            worktree,
            branch: branch.to_string(),
            previous_id: session.provider_by_branch.get(branch).cloned(),
        };
        Ok(guard)
    }
}

impl TurnGuard<'_> {
    fn commit(&self, provider_id: String) {
        if let Some(session) = self.sessions.0.lock().get_mut(&self.worktree) {
            session
                .provider_by_branch
                .insert(self.branch.clone(), provider_id);
        }
    }
}

impl Drop for TurnGuard<'_> {
    fn drop(&mut self) {
        if let Some(session) = self.sessions.0.lock().get_mut(&self.worktree) {
            session.busy = false;
        }
    }
}

#[derive(Deserialize)]
struct ProviderResult {
    #[serde(rename = "type")]
    kind: String,
    is_error: bool,
    session_id: String,
    #[serde(default)]
    result: String,
    #[serde(default)]
    permission_denials: Vec<serde_json::Value>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatAnswer {
    text: String,
    permission_denied: bool,
}

fn is_session_id(value: &str) -> bool {
    value.len() == 36
        && value.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}

fn parse_result(
    stdout: &[u8],
    stderr: &[u8],
    success: bool,
    previous: Option<&str>,
) -> Result<(String, ChatAnswer), String> {
    if let Ok(result) = serde_json::from_slice::<ProviderResult>(stdout) {
        if success
            && !result.is_error
            && result.kind == "result"
            && is_session_id(&result.session_id)
            && previous.is_none_or(|id| id.eq_ignore_ascii_case(&result.session_id))
            && (!result.result.trim().is_empty() || !result.permission_denials.is_empty())
        {
            return Ok((
                result.session_id,
                ChatAnswer {
                    text: result.result,
                    permission_denied: !result.permission_denials.is_empty(),
                },
            ));
        }
    }
    // CLI diagnostics may include repo text, prompt text or API credentials.
    // Use only known classifiers, never raw error output in exceptions or logs.
    let cue = format!(
        "{}\n{}",
        String::from_utf8_lossy(stdout),
        String::from_utf8_lossy(stderr)
    )
    .to_ascii_lowercase();
    if cue.contains("unknown option") || cue.contains("unknown argument") {
        Err("Update Claude Code to 2.1.259 or later to use this chat.".into())
    } else if cue.contains("not logged in")
        || cue.contains("please run /login")
        || cue.contains("authentication failed")
        || cue.contains("invalid api key")
    {
        Err(
            "Claude Code is not signed in. Sign in to Claude Code in Terminal, then return here."
                .into(),
        )
    } else if cue.contains("rate limit") || cue.contains("usage limit") {
        Err("Claude Code reports a usage limit. Your draft is still here.".into())
    } else if cue.contains("no conversation found") || cue.contains("session not found") {
        Err("Claude could not reopen this chat. Use Terminal, or restart Canopod to start a fresh chat.".into())
    } else {
        Err("Claude did not return a usable reply. Your draft is still here; check Claude Code in Terminal before retrying.".into())
    }
}

fn command_args(previous: Option<&str>) -> Vec<&str> {
    let mut args = vec![
        "--print",
        "--output-format",
        "json",
        "--restricted",
        "--disable-slash-commands",
        "--permission-mode",
        "plan",
        "--permission-prompts",
        "none",
        "--tools",
        "Read,Glob,Grep",
        "--strict-mcp-config",
        "--mcp-config",
        r#"{"mcpServers":{}}"#,
        "--disallowedTools",
        "mcp__*",
        "--settings",
        RESTRICTED_SETTINGS,
    ];
    if let Some(id) = previous {
        args.extend(["--resume", id]);
    }
    args
}

async fn bounded_read(reader: impl AsyncRead + Unpin, limit: usize) -> io::Result<Vec<u8>> {
    let mut data = Vec::new();
    reader
        .take((limit + 1) as u64)
        .read_to_end(&mut data)
        .await?;
    if data.len() > limit {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Claude output limit exceeded",
        ));
    }
    Ok(data)
}

async fn run_claude(
    executable: &Path,
    worktree: &Path,
    prompt: &str,
    previous: Option<&str>,
    timeout: Duration,
) -> Result<(String, ChatAnswer), String> {
    let mut process = Command::new(executable);
    #[cfg(windows)]
    process.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    let mut child = process
        .args(command_args(previous))
        .current_dir(worktree)
        // Keep GUI app PATH lookup consistent with other internal commands.
        .env("PATH", crate::toolchain::effective_path())
        .kill_on_drop(true)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| {
            if error.kind() == io::ErrorKind::NotFound {
                "Claude Code was not found. Install the Claude Code CLI on PATH and sign in in Terminal."
            } else {
                "Canopod could not launch Claude Code. Check that it runs in Terminal."
            }
            .to_string()
        })?;
    let mut stdin = child.stdin.take().ok_or("Could not open Claude input.")?;
    let stdout = child.stdout.take().ok_or("Could not read Claude output.")?;
    let stderr = child
        .stderr
        .take()
        .ok_or("Could not read Claude diagnostics.")?;
    let completed = tokio::time::timeout(timeout, async move {
        tokio::try_join!(
            async move {
                // Never pass the user's prompt in argv or via an evaluated shell.
                // A CLI that fails before consuming input can close the pipe;
                // retain the structured diagnostics for error classification.
                match stdin.write_all(prompt.as_bytes()).await {
                    Ok(()) => stdin.shutdown().await,
                    Err(err) if err.kind() == io::ErrorKind::BrokenPipe => Ok(()),
                    Err(err) => Err(err),
                }
            },
            bounded_read(stdout, MAX_STDOUT),
            bounded_read(stderr, MAX_STDERR),
            child.wait(),
        )
    })
    .await;
    let (_, stdout, stderr, status) = match completed {
        Err(_) => {
            return Err(
                "Claude took too long. No reply was confirmed; your draft is still here.".into(),
            )
        }
        Ok(Err(error)) if error.kind() == io::ErrorKind::InvalidData => {
            return Err("Claude returned too much output. Try a narrower question.".into());
        }
        Ok(Err(_)) => {
            return Err("Canopod lost the Claude connection. No reply was confirmed.".into())
        }
        Ok(Ok(output)) => output,
    };
    parse_result(&stdout, &stderr, status.success(), previous)
}

#[cfg(feature = "desktop")]
#[tauri::command]
pub(crate) async fn claude_chat_send(
    caller: tauri::Webview,
    context: tauri::State<'_, crate::runtime::RuntimeContext>,
    sessions: tauri::State<'_, ChatSessions>,
    wt_key: String,
    branch: String,
    prompt: String,
) -> Result<ChatAnswer, String> {
    if caller.label() != "main" {
        return Err("Claude chat is available only in the main Canopod window.".into());
    }
    if prompt.trim().is_empty() || prompt.len() > MAX_PROMPT_BYTES {
        return Err("Enter a question under 24 KB.".into());
    }
    let state = context.state::<crate::state::AppState>();
    let selected = state
        .wt_context(&wt_key)
        .ok_or("This worktree is no longer registered.")?;
    if selected.branch != branch {
        return Err(
            "The worktree branch changed. Reopen Claude chat for the current branch.".into(),
        );
    }
    let cwd = Path::new(&wt_key);
    if !cwd.is_absolute() || !cwd.is_dir() {
        return Err("This worktree directory is unavailable.".into());
    }
    let turn = sessions.start(wt_key.clone(), &branch)?;
    let (session_id, answer) = run_claude(
        Path::new("claude"),
        cwd,
        &prompt,
        turn.previous_id.as_deref(),
        TURN_TIMEOUT,
    )
    .await?;
    if state
        .wt_context(&wt_key)
        .is_none_or(|now| now.branch != branch || now.repo_id != selected.repo_id)
    {
        return Err("The worktree changed while Claude was answering. No reply was attached to this branch.".into());
    }
    turn.commit(session_id);
    Ok(answer)
}

#[cfg(test)]
mod tests {
    use super::*;

    const ID: &str = "550e8400-e29b-41d4-a716-446655440000";

    #[test]
    fn validates_session_and_reads_provider_result() {
        let output = serde_json::json!({
            "type": "result", "is_error": false, "session_id": ID, "result": "I found it.",
            "permission_denials": [{ "tool_name": "Read" }],
        });
        let bytes = serde_json::to_vec(&output).unwrap();
        let (id, answer) = parse_result(&bytes, b"", true, Some(ID)).unwrap();
        assert_eq!(id, ID);
        assert_eq!(answer.text, "I found it.");
        assert!(answer.permission_denied);
        assert!(parse_result(&bytes, b"", true, Some("different")).is_err());
        assert!(parse_result(&bytes, b"", false, None).is_err());
        assert!(parse_result(b"plain terminal text", b"", true, None).is_err());
        assert!(parse_result(b"", b"invalid API key SECRET", false, None)
            .unwrap_err()
            .contains("Sign in"));
        assert!(!parse_result(b"", b"invalid API key SECRET", false, None)
            .unwrap_err()
            .contains("SECRET"));
    }

    #[test]
    fn isolates_sessions_by_worktree_and_refuses_concurrent_turns() {
        let sessions = ChatSessions::default();
        let primary = sessions.start("/one".into(), "feat").unwrap();
        assert!(sessions.start("/one".into(), "feat").is_err());
        assert!(sessions.start("/one".into(), "another").is_err());
        let secondary = sessions.start("/two".into(), "feat").unwrap();
        assert!(secondary.previous_id.is_none());
        primary.commit(ID.to_string());
        drop(primary);
        let resumed = sessions.start("/one".into(), "feat").unwrap();
        assert_eq!(resumed.previous_id.as_deref(), Some(ID));
        drop(resumed);
        assert!(sessions
            .start("/one".into(), "another")
            .unwrap()
            .previous_id
            .is_none());
        let same_branch = sessions.start("/one".into(), "feat").unwrap();
        assert_eq!(same_branch.previous_id.as_deref(), Some(ID));
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn fake_cli_gets_restricted_args_correct_cwd_and_literal_stdin() {
        use std::os::unix::fs::PermissionsExt;
        let temp = tempfile::tempdir().unwrap();
        let cwd = temp.path().join("test worktree");
        std::fs::create_dir(&cwd).unwrap();
        let cli = temp.path().join("fake-claude");
        std::fs::write(
            &cli,
            format!(
                r#"#!/bin/sh
case "$PWD" in *"/test worktree") ;; *) exit 90 ;; esac
case " $* " in *" --restricted "*) ;; *) exit 91 ;; esac
case " $* " in *" --permission-prompts none "*) ;; *) exit 93 ;; esac
case " $* " in *" --tools Read,Glob,Grep "*) ;; *) exit 94 ;; esac
case " $* " in *" --resume {ID} "*) ;; *) exit 95 ;; esac
prompt=$(cat)
test "$prompt" = '$(printf shell-injection) --resume nowhere' || exit 92
printf '%s' '{{"type":"result","is_error":false,"session_id":"{ID}","result":"literal input ok"}}'
"#,
            ),
        )
        .unwrap();
        std::fs::set_permissions(&cli, std::fs::Permissions::from_mode(0o700)).unwrap();
        let (_, reply) = run_claude(
            &cli,
            &cwd,
            "$(printf shell-injection) --resume nowhere",
            Some(ID),
            Duration::from_secs(5),
        )
        .await
        .unwrap();
        assert_eq!(reply.text, "literal input ok");
    }

    #[tokio::test]
    async fn bounds_cli_output() {
        assert!(bounded_read(&b"abc"[..], 2).await.is_err());
        assert_eq!(bounded_read(&b"abc"[..], 3).await.unwrap(), b"abc");
    }
}
