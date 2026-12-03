//! Native child webviews for worktree previews. They are remote/unprivileged
//! even though they sit inside the main window. Never inject application JS,
//! alter page/TLS policies, or expose preview labels through capabilities.
use crate::{
    runtime::RuntimeContext,
    state::{AppState, RepoNode, SvcStatus},
};
use serde::{Deserialize, Serialize};
use tauri::{
    webview::{DownloadEvent, NewWindowResponse, WebviewBuilder},
    Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview, WebviewUrl,
};
use tauri_plugin_opener::OpenerExt;

const PREFIX: &str = "qa-preview-";

pub(crate) fn is_preview_label(label: &str) -> bool {
    label.starts_with(PREFIX)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Bounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl Bounds {
    fn valid(&self) -> bool {
        [self.x, self.y, self.width, self.height]
            .into_iter()
            .all(|value| value.is_finite() && (0. ..=32_768.).contains(&value))
            && self.width >= 1.
            && self.height >= 1.
    }

    fn position(&self) -> LogicalPosition<f64> {
        LogicalPosition::new(self.x, self.y)
    }

    fn size(&self) -> LogicalSize<f64> {
        LogicalSize::new(self.width, self.height)
    }
}

#[derive(Deserialize)]
#[serde(
    tag = "action",
    rename_all = "camelCase",
    rename_all_fields = "camelCase"
)]
pub(crate) enum Request {
    Show {
        id: String,
        wt_key: String,
        service_key: String,
        port: u16,
        bounds: Bounds,
    },
    Hide {
        id: String,
    },
    Reload {
        id: String,
        wt_key: String,
        service_key: String,
        port: u16,
    },
    Close {
        id: String,
    },
    OpenExternal {
        wt_key: String,
        service_key: String,
        port: u16,
    },
}

#[derive(Clone, Serialize)]
struct Blocked {
    id: String,
    kind: &'static str,
}

fn blocked(app: &tauri::AppHandle, id: &str, kind: &'static str) {
    let _ = app.emit_to(
        EventTarget::webview("main"),
        "worktree-preview:blocked",
        Blocked {
            id: id.into(),
            kind,
        },
    );
}

fn label(id: &str) -> Result<String, String> {
    if id.is_empty()
        || id.len() > 80
        || !id
            .bytes()
            .all(|value| value.is_ascii_alphanumeric() || value == b'-')
    {
        return Err("Invalid preview identifier".into());
    }
    Ok(format!("{PREFIX}{id}"))
}

fn service_port(
    tree: &[RepoNode],
    wt_key: &str,
    service_key: &str,
    expected: u16,
) -> Result<(), String> {
    let service = tree
        .iter()
        .flat_map(|repo| &repo.worktrees)
        .find(|worktree| worktree.wt_key == wt_key)
        .and_then(|worktree| {
            worktree
                .services
                .iter()
                .find(|service| service.svc_key == service_key && service.kind != "worker")
        })
        .ok_or("This service does not belong to the selected worktree")?;
    if service.status != SvcStatus::Running {
        return Err("Start this service before opening its preview".into());
    }
    if expected < 1024 || service.port != Some(u32::from(expected)) {
        return Err("The service port has changed or cannot be previewed".into());
    }
    // If runtime metadata reports two live services on the same origin, do
    // not present that origin as proof of either specific branch.
    let sharing_port = tree
        .iter()
        .flat_map(|repo| &repo.worktrees)
        .flat_map(|worktree| &worktree.services)
        .any(|other| {
            other.svc_key != service.svc_key
                && other.status == SvcStatus::Running
                && other.port == service.port
        });
    if sharing_port {
        return Err(
            "More than one running service uses this port; assign a unique port first".into(),
        );
    }
    Ok(())
}

fn destination(port: u16) -> Result<Url, String> {
    format!("http://localhost:{port}/")
        .parse()
        .map_err(|_| "Invalid service port".into())
}

fn allowed_navigation(url: &Url, port: u16) -> bool {
    url.scheme() == "http"
        && url.host_str() == Some("localhost")
        && url.port() == Some(port)
        && url.username().is_empty()
        && url.password().is_none()
}

fn validate_service(
    app: &tauri::AppHandle,
    wt_key: &str,
    service_key: &str,
    port: u16,
) -> Result<(), String> {
    // Never embed an app origin or the privileged loopback API, even if a
    // worktree was misconfigured to report their port.
    let context = app.state::<RuntimeContext>();
    let configured_api = crate::app_api::Config::load(&context.path().config)?.port;
    if port == configured_api
        || app
            .config()
            .build
            .dev_url
            .as_ref()
            .and_then(Url::port_or_known_default)
            == Some(port)
    {
        return Err("Canopod's own ports cannot be previewed".into());
    }
    let state = context.state::<AppState>();
    let tree = state.tree.read();
    service_port(&tree, wt_key, service_key, port)
}

#[tauri::command]
pub(crate) async fn preview_surface(caller: Webview, request: Request) -> Result<(), String> {
    if caller.label() != "main" {
        return Err("Only the Canopod workspace can control a preview".into());
    }
    let app = caller.app_handle();
    match request {
        Request::Show {
            id,
            wt_key,
            service_key,
            port,
            bounds,
        } => {
            if !bounds.valid() {
                return Err("Preview does not have a visible workspace area".into());
            }
            validate_service(app, &wt_key, &service_key, port)?;
            let label = label(&id)?;
            let preview = match app.get_webview(&label) {
                Some(existing) => {
                    existing
                        .set_bounds(Rect {
                            position: bounds.position().into(),
                            size: bounds.size().into(),
                        })
                        .map_err(|error| error.to_string())?;
                    existing
                }
                None => {
                    for (other_label, other) in app.webviews() {
                        if is_preview_label(&other_label) {
                            other.close().map_err(|error| error.to_string())?;
                        }
                    }
                    let navigation_app = app.clone();
                    let navigation_id = id.clone();
                    let popup_app = app.clone();
                    let popup_id = id.clone();
                    let download_app = app.clone();
                    let builder =
                        WebviewBuilder::new(label, WebviewUrl::External(destination(port)?))
                            .incognito(true)
                            .disable_drag_drop_handler()
                            .on_navigation(move |url| {
                                let allowed = allowed_navigation(url, port);
                                if !allowed {
                                    blocked(&navigation_app, &navigation_id, "navigation");
                                }
                                allowed
                            })
                            .on_new_window(move |_, _| {
                                blocked(&popup_app, &popup_id, "popup");
                                NewWindowResponse::Deny
                            })
                            .on_download(move |_, event| {
                                if matches!(event, DownloadEvent::Requested { .. }) {
                                    blocked(&download_app, &id, "download");
                                    return false;
                                }
                                true
                            });
                    caller
                        .window()
                        .add_child(builder, bounds.position(), bounds.size())
                        .map_err(|error| error.to_string())?
                }
            };
            preview.show().map_err(|error| error.to_string())?;
        }
        Request::Hide { id } => {
            if let Some(preview) = app.get_webview(&label(&id)?) {
                preview.hide().map_err(|error| error.to_string())?;
            }
        }
        Request::Reload {
            id,
            wt_key,
            service_key,
            port,
        } => {
            validate_service(app, &wt_key, &service_key, port)?;
            let preview = app
                .get_webview(&label(&id)?)
                .ok_or("The preview is not open")?;
            let current = preview.url().ok();
            if current
                .as_ref()
                .is_some_and(|url| allowed_navigation(url, port))
            {
                preview.reload().map_err(|error| error.to_string())?;
            } else {
                preview
                    .navigate(destination(port)?)
                    .map_err(|error| error.to_string())?;
            }
        }
        Request::OpenExternal {
            wt_key,
            service_key,
            port,
        } => {
            validate_service(app, &wt_key, &service_key, port)?;
            app.opener()
                .open_url(destination(port)?.as_str(), None::<String>)
                .map_err(|error| error.to_string())?;
        }
        Request::Close { id } => {
            if let Some(preview) = app.get_webview(&label(&id)?) {
                preview.close().map_err(|error| error.to_string())?;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_navigation_is_http_loopback_at_the_selected_service_port() {
        for allowed in [
            "http://localhost:8782/",
            "http://localhost:8782/new",
            "http://localhost:8782/about#app",
        ] {
            assert!(
                allowed_navigation(&allowed.parse().unwrap(), 8782),
                "{allowed}"
            );
        }
        for denied in [
            "https://localhost:8782/",
            "http://localhost:8783/",
            "http://127.0.0.1:8782/",
            "http://[::1]:8782/",
            "http://localhost.example.com:8782/",
            "http://localhost:8782@example.org/",
            "http://username:password@localhost:8782/",
            "http://192.168.1.2:8782/",
            "http://tauri.localhost:8782/",
            "tauri://localhost/index.html",
            "file:///tmp/index.html",
            "javascript:alert(1)",
        ] {
            assert!(
                !allowed_navigation(&denied.parse().unwrap(), 8782),
                "{denied}"
            );
        }
    }

    #[test]
    fn service_must_be_running_at_the_expected_worktree_port() {
        use crate::state::{ServiceNode, WorktreeNode};
        let mut tree = vec![RepoNode {
            repo_id: "repo".into(),
            name: "Repo".into(),
            path: "/repo".into(),
            worktrees: vec![WorktreeNode {
                wt_key: "/repo/qa".into(),
                branch: "qa/fix".into(),
                path: "/repo/qa".into(),
                is_main: false,
                git: None,
                db_name: None,
                setup: None,
                setup_configured: false,
                pinned: false,
                services: vec![ServiceNode {
                    svc_key: "/repo/qa::front".into(),
                    service_id: "front".into(),
                    name: "Frontend".into(),
                    kind: "web".into(),
                    port: Some(8782),
                    derived_port: Some(8782),
                    status: SvcStatus::Running,
                }],
            }],
        }];
        let key = "/repo/qa::front";
        assert!(service_port(&tree, "/repo/qa", key, 8782).is_ok());
        assert!(service_port(&tree, "/repo", key, 8782).is_err());
        assert!(service_port(&tree, "/repo/qa", key, 8783).is_err());
        let mut other = tree[0].worktrees[0].clone();
        other.wt_key = "/repo/other".into();
        other.services[0].svc_key = "/repo/other::front".into();
        tree[0].worktrees.push(other);
        assert!(service_port(&tree, "/repo/qa", key, 8782).is_err());
        tree[0].worktrees.pop();
        tree[0].worktrees[0].services[0].status = SvcStatus::Starting;
        assert!(service_port(&tree, "/repo/qa", key, 8782).is_err());
    }

    #[test]
    fn preview_labels_cannot_overlap_with_existing_privileged_views() {
        let label = label("terminal-44").unwrap();
        assert!(is_preview_label(&label));
        assert!(!is_preview_label("main"));
        assert!(!is_preview_label("term-44"));
        assert!(super::label("main/../popover").is_err());
    }

    #[test]
    fn preview_requires_valid_visible_bounds() {
        assert!(!Bounds {
            x: -100.,
            y: 10.,
            width: 200.,
            height: 200.
        }
        .valid());
        assert!(!Bounds {
            x: 0.,
            y: 0.,
            width: f64::NAN,
            height: 200.
        }
        .valid());
        assert!(!Bounds {
            x: 0.,
            y: 0.,
            width: 0.,
            height: 200.
        }
        .valid());
        assert!(Bounds {
            x: 40.,
            y: 100.,
            width: 200.,
            height: 200.
        }
        .valid());
    }

    #[test]
    fn preview_origin_never_inherits_app_plugin_capabilities() {
        let config: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/default.json")).unwrap();
        assert!(config.get("windows").is_none());
        assert!(config.get("remote").is_none());
        let labels = config["webviews"].as_array().unwrap();
        assert_eq!(labels, &["main", "popover", "term-*"]);
    }
}
