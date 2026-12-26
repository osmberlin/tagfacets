//! The HTTP API, see `docs/api.md`.

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use anyhow::Result;
use axum::extract::{FromRequestParts, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, StatusCode, header};
use axum::middleware::map_response;
use axum::response::{IntoResponse, Response};
use axum::routing::{get, get_service};
use axum::{Json, Router};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tokio::signal::unix::{SignalKind, signal};
use tower_http::compression::CompressionLayer;
use tower_http::cors::CorsLayer;
use tower_http::services::{ServeDir, ServeFile};

use crate::mcp;
use crate::service::{Datasets, Error, Library};

/// Serve until Ctrl-C or, as containers and service managers do it, SIGTERM.
pub async fn serve(
    library: Arc<Library>,
    app: Option<PathBuf>,
    listen: SocketAddr,
    hosts: Vec<String>,
) -> Result<()> {
    let listener = tokio::net::TcpListener::bind(listen).await?;
    eprintln!("listening on http://{}", listener.local_addr()?);
    tokio::spawn(library.clone().follow());
    let router = router(library, app.as_deref(), hosts);
    axum::serve(listener, router).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

async fn shutdown() {
    let stop = async |kind| match signal(kind) {
        Ok(mut signal) => {
            signal.recv().await;
        }
        Err(error) => {
            eprintln!("cannot listen for signals: {error}");
            std::future::pending::<()>().await;
        }
    };
    tokio::select! {
        () = stop(SignalKind::interrupt()) => {}
        () = stop(SignalKind::terminate()) => {}
    }
}

/// All routes. `app` is the folder of the built web app, `hosts` are extra host names for MCP.
fn router(library: Arc<Library>, app: Option<&Path>, hosts: Vec<String>) -> Router {
    let api = Router::new()
        .route("/datasets", question(|datasets, _: &NoParams| Ok(datasets.list())))
        .route("/count", question(Datasets::count))
        .route("/breakdown", question(Datasets::breakdown))
        .route("/items", question(Datasets::items))
        .route("/matrix", question(Datasets::matrix))
        .route("/keys", question(Datasets::keys))
        .route("/tags", question(Datasets::tags))
        .route("/search", question(Datasets::search))
        .route("/docs", question(Datasets::docs))
        .fallback(async || problem(StatusCode::NOT_FOUND, "there is no such endpoint"))
        .with_state(library.clone())
        // The data is public and read-only, so any website may use it.
        .layer(CorsLayer::permissive());
    let mut router = Router::new().nest("/api", api).nest_service("/mcp", mcp::http_service(library, hosts));
    if let Some(app) = app {
        // Unknown paths get the app, which does its own routing.
        let files = ServeDir::new(app).fallback(ServeFile::new(app.join("index.html")));
        // Names in `assets` contain a hash of the content. A missing file must not become the page.
        let assets = Router::new()
            .fallback_service(get_service(ServeDir::new(app.join("assets"))))
            .layer(map_response(keep_forever));
        router = router.nest("/assets", assets).fallback_service(get_service(files));
    }
    router.layer(CompressionLayer::new())
}

async fn keep_forever(mut response: Response) -> Response {
    if response.status().is_success() {
        let forever = HeaderValue::from_static("public, max-age=31536000, immutable");
        response.headers_mut().insert(header::CACHE_CONTROL, forever);
    }
    response
}

/// The parameters of a question that has none.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NoParams {}

/// A GET route that reads its parameters from the query string and answers with JSON.
///
/// Browsers may keep an answer but ask each time whether it still holds. That costs no computation, and a
/// page never mixes numbers from before and after an update.
fn question<R, A>(answer: fn(&Datasets, &R) -> Result<A, Error>) -> axum::routing::MethodRouter<Arc<Library>>
where
    R: DeserializeOwned + Send + 'static,
    A: Serialize + Send + 'static,
{
    get(async move |State(library): State<Arc<Library>>, headers: HeaderMap, Params(request): Params<R>| {
        let datasets = library.current();
        // Weak, because the same answer can go out compressed or not.
        let version = format!("W/\"{}\"", datasets.version());
        let known = headers.get_all(header::IF_NONE_MATCH).iter().filter_map(|tags| tags.to_str().ok());
        let is_known = known.flat_map(|tags| tags.split(',')).any(|tag| tag.trim() == version);
        let caching = [(header::CACHE_CONTROL, "public, no-cache".to_owned()), (header::ETAG, version)];
        if is_known {
            let vary = [(header::VARY, "accept-encoding")];
            return (StatusCode::NOT_MODIFIED, caching, vary).into_response();
        }
        match library.ask(datasets, request, answer).await {
            Ok(answer) => (caching, Json(answer)).into_response(),
            Err(Error::Crashed) => problem(StatusCode::INTERNAL_SERVER_ERROR, &Error::Crashed.to_string()),
            Err(error) => {
                let status = match error {
                    Error::UnknownDataset(_) => StatusCode::NOT_FOUND,
                    _ => StatusCode::BAD_REQUEST,
                };
                // The version tells a client that its list of datasets may be old.
                (caching, problem(status, &error.to_string())).into_response()
            }
        }
    })
}

fn problem(status: StatusCode, message: &str) -> Response {
    (status, Json(serde_json::json!({ "error": message }))).into_response()
}

/// Query string parameters. Repeated names become lists.
struct Params<T>(T);

impl<T: DeserializeOwned, S: Send + Sync> FromRequestParts<S> for Params<T> {
    type Rejection = Response;

    async fn from_request_parts(parts: &mut Parts, state: &S) -> Result<Self, Response> {
        match axum_extra::extract::Query::from_request_parts(parts, state).await {
            Ok(axum_extra::extract::Query(params)) => Ok(Self(params)),
            Err(error) => Err(problem(StatusCode::BAD_REQUEST, &error.body_text())),
        }
    }
}

#[cfg(test)]
mod tests {
    use axum::body::Body;
    use axum::http::Request;
    use http_body_util::BodyExt;
    use serde_json::{Value, json};
    use tower::ServiceExt;

    use super::*;

    /// A small handmade extract: `tests/data/README.md` says what is in it.
    fn example(folder: &Path) -> Library {
        let pbf = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/paths.osm.pbf");
        tagfacets_core::build::build(&pbf, &folder.join("paths.tagfacets"), "paths", |_| {}).unwrap();
        Library::open(folder).unwrap()
    }

    async fn send(request: Request<Body>) -> (StatusCode, Value) {
        let folder = tempfile::tempdir().unwrap();
        let page = |title| json!({ "title": title, "description": "About it" });
        let values =
            json!({ "gravel": { "status": "in use", "projects": 3, "en": page("Tag:surface=gravel") } });
        let wiki =
            json!({ "keys": { "surface": { "projects": 61, "en": page("Key:surface"), "values": values } } });
        std::fs::write(folder.path().join("wiki.json"), wiki.to_string()).unwrap();
        let library = Arc::new(example(folder.path()));
        let response = router(library, None, Vec::new()).oneshot(request).await.unwrap();
        let status = response.status();
        let body = response.into_body().collect().await.unwrap().to_bytes();
        (status, serde_json::from_slice(&body).unwrap_or(Value::Null))
    }

    #[tokio::test]
    async fn browsers_keep_assets_but_not_the_page() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::create_dir(folder.path().join("assets")).unwrap();
        std::fs::write(folder.path().join("index.html"), "page").unwrap();
        std::fs::write(folder.path().join("assets/app-1a2b.js"), "script").unwrap();
        let library = Arc::new(example(folder.path()));
        let ask = async |path: &str| {
            let request = Request::get(path).body(Body::empty()).unwrap();
            let router = router(library.clone(), Some(folder.path()), Vec::new());
            let response = router.oneshot(request).await.unwrap();
            let cached = response.headers().contains_key(header::CACHE_CONTROL);
            (response.status().as_u16(), cached)
        };
        assert_eq!(ask("/assets/app-1a2b.js").await, (200, true));
        assert_eq!(ask("/assets/gone.js").await, (404, false));
        assert_eq!(ask("/some/page").await, (200, false));
    }

    async fn api(path: &str) -> (StatusCode, Value) {
        send(Request::get(format!("/api{path}")).body(Body::empty()).unwrap()).await
    }

    #[tokio::test]
    async fn answers_questions() {
        let (status, datasets) = api("/datasets").await;
        assert_eq!(status, StatusCode::OK);
        assert_eq!(datasets["datasets"][0]["id"], "paths");
        assert_eq!(datasets["datasets"][0]["tagged"], json!({ "node": 2, "way": 5, "relation": 1 }));

        let (_, count) =
            api("/count?dataset=paths&filter=highway%3Dtrack&filter=!surface&type=way&type=node").await;
        assert_eq!(count, json!({ "total": 1, "by_type": { "node": 0, "way": 1, "relation": 0 } }));

        let (_, split) = api("/breakdown?dataset=paths&filter=highway&key=surface&limit=1").await;
        let gravel = json!([{ "value": "gravel", "count": 2 }]);
        assert_eq!(split, json!({ "total": 5, "missing": 2, "distinct": 2, "values": gravel, "other": 1 }));

        let (_, items) = api("/items?dataset=paths&key=traffic_sign&filter=traffic_sign").await;
        assert_eq!(items["items"][0], json!({ "value": "1022-10", "count": 2 }));

        let (_, matrix) =
            api("/matrix?dataset=paths&filter=highway&row_key=highway&column_key=surface").await;
        assert_eq!(matrix["rows"][0], json!({ "kind": "value", "value": "track", "count": 3 }));
        assert_eq!(matrix["cells"][0], json!([2, 0, 0, 1]));

        let (_, keys) = api("/keys?dataset=paths&filter=highway%3Dtrack&limit=2").await;
        assert_eq!(keys["keys"][1], json!({ "key": "surface", "count": 2, "count_all": 3 }));
        assert_eq!(keys["no_other_key"], 1);

        let (_, tags) = api("/tags?dataset=paths&filter=highway%3Dtrack&limit=1").await;
        let gravel = json!([{ "key": "surface", "value": "gravel", "count": 2 }]);
        assert_eq!(tags, json!({ "total": 3, "tags": gravel }));

        let (_, keys) = api("/keys?dataset=paths&text=SIGN").await;
        assert_eq!(keys["keys"][0]["key"], "traffic_sign");
        let (_, tags) = api("/search?dataset=paths&text=grav").await;
        assert_eq!(tags["tags"], json!([{ "key": "surface", "value": "gravel", "count": 2 }]));
    }

    #[tokio::test]
    async fn takes_over_new_files_but_no_damaged_ones() {
        let folder = tempfile::tempdir().unwrap();
        let library = Arc::new(example(folder.path()));
        let ask = async |known: Option<&str>| {
            let mut request = Request::get("/api/count?dataset=paths");
            if let Some(version) = known {
                request = request.header(header::IF_NONE_MATCH, version);
            }
            let router = router(library.clone(), None, Vec::new());
            let response = router.oneshot(request.body(Body::empty()).unwrap()).await.unwrap();
            let version = response.headers()[header::ETAG].to_str().unwrap().to_owned();
            (response.status().as_u16(), version)
        };
        let (_, first) = ask(None).await;
        assert_eq!(ask(Some(&first)).await, (304, first.clone()));
        assert!(!library.refresh().unwrap(), "nothing changed");

        // The same data again: another file, but no reason to ask again.
        let index = folder.path().join("paths.tagfacets");
        let copy = std::fs::read(&index).unwrap();
        let replace = |content: &[u8]| {
            std::fs::write(folder.path().join("new"), content).unwrap();
            std::fs::rename(folder.path().join("new"), &index).unwrap();
        };
        replace(&copy);
        assert!(library.refresh().unwrap());
        assert_eq!(ask(Some(&first)).await.0, 304);

        // A replacement that cannot be used. The last byte is padding, so this one is only found by
        // reading everything.
        let mut damaged = copy.clone();
        let last = damaged.len() - 9;
        damaged[last] ^= 1;
        for unusable in [&damaged[..], &copy[..copy.len() / 2], b"TAGFACET"] {
            replace(unusable);
            assert!(!library.refresh().unwrap());
            assert_eq!(ask(Some(&first)).await.0, 304, "the old file still answers");
            assert!(Library::open(folder.path()).is_err(), "a restart does not use it either");
        }

        // It does not keep other files from being taken over.
        std::fs::write(folder.path().join("more.tagfacets"), &copy).unwrap();
        std::fs::write(folder.path().join("broken.tagfacets"), &damaged).unwrap();
        std::os::unix::fs::symlink("nowhere", folder.path().join("link.tagfacets")).unwrap();
        assert!(library.refresh().unwrap());
        let ids = || library.current().list().datasets.into_iter().map(|d| d.id).collect::<Vec<_>>();
        assert_eq!(ids(), ["more", "paths"]);
        let (status, second) = ask(Some(&first)).await;
        assert_eq!(status, 200);
        assert_ne!(first, second);
        assert!(!library.refresh().unwrap(), "unusable files are no news");

        std::fs::write(
            folder.path().join("wiki.json"),
            r#"{ "keys": { "surface": { "projects": 1, "values": {} } } }"#,
        )
        .unwrap();
        assert!(library.refresh().unwrap());
        let (_, with_wiki) = ask(None).await;
        assert_ne!(second, with_wiki);
        std::fs::write(folder.path().join("wiki.json"), "{ \"keys\": {").unwrap();
        assert!(!library.refresh().unwrap());
        assert_eq!(ask(None).await.1, with_wiki, "the old descriptions stay");

        for file in ["more.tagfacets", "broken.tagfacets", "link.tagfacets", "wiki.json"] {
            std::fs::remove_file(folder.path().join(file)).unwrap();
        }
        replace(&copy);
        assert!(library.refresh().unwrap());
        assert_eq!(ask(None).await, (200, first));
        std::fs::remove_file(&index).unwrap();
        assert!(library.refresh().is_err(), "an empty folder is a mistake");
        std::fs::write(folder.path().join("broken.tagfacets"), &damaged).unwrap();
        assert!(library.refresh().is_err(), "and so is one without a usable file");
        assert_eq!(ids(), ["paths"]);
    }

    #[tokio::test]
    async fn quotes_the_wiki() {
        let (_, docs) = api("/docs?key=surface").await;
        assert_eq!(docs["key"]["projects"], 61);
        assert_eq!(docs["values"]["gravel"]["en"]["title"], "Tag:surface=gravel");
        let (_, docs) = api("/docs?key=surface&value=mud").await;
        assert_eq!(docs["values"], json!({}));
        let (status, docs) = api("/docs?key=nope").await;
        assert_eq!((status, &docs["key"]), (StatusCode::OK, &Value::Null));
    }

    #[tokio::test]
    async fn explains_mistakes() {
        for (path, status, text) in [
            ("/count?dataset=nope", StatusCode::NOT_FOUND, "no dataset `nope`"),
            ("/count", StatusCode::BAD_REQUEST, "missing field `dataset`"),
            ("/count?dataset=paths&filters=highway", StatusCode::BAD_REQUEST, "unknown field `filters`"),
            ("/count?dataset=paths&filter=%3Dx", StatusCode::BAD_REQUEST, "the key is empty"),
            ("/count?dataset=paths&type=area", StatusCode::BAD_REQUEST, "unknown variant `area`"),
            ("/keys?dataset=paths&limit=1001", StatusCode::BAD_REQUEST, "`limit` is 1001"),
            ("/tags?dataset=paths&limit=1001", StatusCode::BAD_REQUEST, "`limit` is 1001"),
            ("/items?dataset=paths&key=a&limit=1001", StatusCode::BAD_REQUEST, "`limit` is 1001"),
            ("/matrix?dataset=paths&row_key=a&column_key=b&rows=51", StatusCode::BAD_REQUEST, "`rows` is 51"),
            ("/matrix?dataset=paths&row_key=a&column_key=b&columns=51", StatusCode::BAD_REQUEST, "`columns`"),
            (
                &format!("/count?dataset=paths{}", "&filter=a".repeat(21)),
                StatusCode::BAD_REQUEST,
                "`filters`",
            ),
            ("/nope", StatusCode::NOT_FOUND, "no such endpoint"),
        ] {
            let (got, body) = api(path).await;
            assert_eq!(got, status, "{path}");
            assert!(body["error"].as_str().unwrap().contains(text), "{path}: {body}");
        }
    }

    #[tokio::test]
    async fn names_unknown_keys() {
        let (_, split) = api("/breakdown?dataset=paths&filter=hihgway&filter=highway&key=surfcae").await;
        assert_eq!(split["unknown_keys"], json!(["hihgway", "surfcae"]));
        let (_, split) = api("/breakdown?dataset=paths&filter=highway&key=surface").await;
        assert_eq!(split.get("unknown_keys"), None);
    }

    #[test]
    fn skips_unusable_files() {
        let folder = tempfile::tempdir().unwrap();
        std::fs::write(folder.path().join("old.tagfacets"), "TAGFACET").unwrap();
        assert!(Library::open(folder.path()).is_err(), "nothing usable");
        let pbf = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/data/paths.osm.pbf");
        tagfacets_core::build::build(&pbf, &folder.path().join("paths.tagfacets"), "paths", |_| {}).unwrap();
        assert_eq!(Library::open(folder.path()).unwrap().current().list().datasets.len(), 1);
    }

    async fn mcp(method: &str, params: Value) -> Value {
        let body = json!({ "jsonrpc": "2.0", "id": 1, "method": method, "params": params });
        let request = Request::post("/mcp")
            .header("host", "localhost")
            .header("content-type", "application/json")
            .header("accept", "application/json, text/event-stream")
            .header("mcp-protocol-version", "2025-06-18")
            .body(Body::from(body.to_string()))
            .unwrap();
        let (status, body) = send(request).await;
        assert_eq!(status, StatusCode::OK, "{method}: {body}");
        body["result"].clone()
    }

    #[tokio::test]
    async fn mcp_offers_the_same_questions() {
        let tools = mcp("tools/list", json!({})).await;
        let names: Vec<_> =
            tools["tools"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
        assert_eq!(names.len(), 9, "{names:?}");

        let arguments = json!({ "dataset": "paths", "filter": ["highway=track"], "key": "surface" });
        let split = mcp("tools/call", json!({ "name": "split_by_key", "arguments": arguments })).await;
        assert_eq!(split["structuredContent"]["values"], json!([{ "value": "gravel", "count": 2 }]));

        let arguments = json!({ "dataset": "nope" });
        let failed = mcp("tools/call", json!({ "name": "count_objects", "arguments": arguments })).await;
        assert_eq!(failed["isError"], true);
    }
}
