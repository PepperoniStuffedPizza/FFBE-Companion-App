### What's new
{{CHANGES}}

### Which file do I need?

| You want to… | Download | How |
|---|---|---|
| **Use it in a browser** | nothing | Open {{PAGES}} |
| **Install it on Android** (works offline) | `ffbe-companion-{{NAME}}.apk` | Open the file on your phone and allow "Install unknown apps" for your browser or Files app when asked. Updates install over the top and keep your box. Already have the app? Account › Save & updates › Check for updates. |
| **Host it yourself** | `ffbe-companion-web-{{NAME}}.zip` | Unzip and serve the folder with any web server (it must be served over http, not opened as a file). |
| **Run it in Docker** | nothing, or `ffbe-companion-docker-{{NAME}}.tar.gz` | `docker run -d -p 8820:80 {{IMAGE}}:{{VERSION}}`, or offline: `docker load -i ffbe-companion-docker-{{NAME}}.tar.gz` then `docker run -d -p 8820:80 ffbe-companion:{{VERSION}}`. Open http://localhost:8820 |

Docker tags: `{{IMAGE}}:{{VERSION}}`, `:build-{{BUILD}}`, `:latest`. Check downloads against `SHA256SUMS.txt`.
