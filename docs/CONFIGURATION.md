# Configuration reference

The configuration panel is shown in the left-hand application column. Advanced settings are collapsed initially. The settings below describe the controls and defaults in the current implementation.

## General settings

### Total Page Limit

An optional cap on the number of ingested pages/resources. It is disabled by default; its stored starting value is `50`. When enabled, the crawler stops scheduling work after the configured count is reached. Successful HTML pages increment the count; API-like resources increment it only when **Include API Content** is enabled. The limit is checked before a queue batch and again for each item in that batch.

### URL Filter

The URL filter has two modes:

- **Include:** URLs matching the configured pattern are ingested as content. Non-matching HTML URLs can still be fetched and rendered in discovery-only mode so their links can lead to matching pages.
- **Exclude:** matching URLs are marked blocked and are not fetched.

The filter is empty by default and its mode defaults to Include. Patterns are comma-separated and matched case-insensitively against the URL pathname (not its query string or fragment).

Supported pattern forms:

| Form | Meaning |
| --- | --- |
| `docs` | Exact path-segment match |
| `blog/` | Exact segment `blog` after surrounding slashes are removed |
| `doc*` | Segment prefix match |
| `*guide` | Segment suffix match |
| `*guide*` | Segment substring match |
| `*.pdf` | Path ending in `.pdf` |
| `*.html`, `*.htm` | Explicit HTML extensions and pretty paths with no extension or a trailing slash |
| `docs, *.pdf` | In Include mode, a path-segment match and an extension match are both required; in Exclude mode, either match blocks the URL |

For path-only or extension-only patterns, any matching rule is sufficient. Filter checks use the path, so query parameters do not change whether a path pattern matches.

## Advanced settings

### Max Output Size

Optional maximum output size in KB. It is disabled by default with a stored value of `5120` KB. The limit is applied to the assembled summary, directory, and page-content output. The current implementation uses JavaScript string lengths for its budget (`1024` characters per configured KB), rather than measuring encoded file bytes. When the next page-content block would exceed the limit, the generator appends a truncation marker and stops adding further page content.

### Limit Links per Page

Optional cap on the number of new links added to the crawl tree from one page. It is disabled by default with a stored value of `50`. The cap applies to newly accepted child links/anchors after URL scope and deduplication checks.

### Disable Strict TLS Verification

Controls the `strictTLS` value sent to the proxy. Strict TLS is enabled by default. Turning on **Disable Strict TLS Verification** sends `strictTLS=false`, which asks the bundled proxy to disable upstream certificate verification. This reduces transport verification and should only be used when necessary; it is not a general fix for network errors.

### Crawl Depth

Maximum link depth from the root page. The UI offers values from `1` to `5`; the default is `5`. The root is depth `0`, so a depth of `1` allows the root page's direct children to be processed, while deeper values permit more levels.

### Dynamic Wait

The iframe hydration grace period, in seconds. The UI offers `0`, `2`, `5`, `8`, and `10` seconds; the default is `2`. Once the iframe document reaches `interactive` or `complete`, the crawler waits this additional period before taking the preferred snapshot. The separate hard timeout remains fixed at 12 seconds.

### Include API Content

Disabled by default. When enabled, the text of classified API-like responses is included in the final page-content section. When disabled, the crawler still records API resources in the crawl structure but omits their response text from the assembled content.

### Custom Proxy Server

Disabled by default. When enabled, the supplied URL replaces the default proxy endpoint. Enter the full compatible endpoint, for example `https://proxy.example.com/api/proxy`. The frontend appends the encoded `url` and `strictTLS` query parameters to this endpoint.

The Custom Proxy Server panel links to the [WebIngest compatible proxy specification](PROXY_SERVER_SPEC.md), also available in the application at `/proxy-server-spec.html`.

## Defaults at a glance

| Setting | Initial value |
| --- | --- |
| Crawl depth | `5` |
| Dynamic wait | `2` seconds |
| Include API content | Off |
| Strict TLS verification | On |
| Total page limit | Off; stored value `50` |
| URL filter | Include; empty pattern |
| Maximum output size | Off; stored value `5120` KB |
| Links per page | Off; stored value `50` |
| Custom proxy | Off; default endpoint `http://localhost:3000/api/proxy` |
