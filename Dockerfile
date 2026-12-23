FROM node:20-bookworm-slim AS frontend-build
# Build-time defaults; override with --build-arg to point at a Gravatar proxy.
ARG VITE_GRAVATAR_BASE_URL=https://secure.gravatar.com/avatar/
ARG VITE_GRAVATAR_DEFAULT_IMAGE=mp
ENV VITE_GRAVATAR_BASE_URL=${VITE_GRAVATAR_BASE_URL} \
    VITE_GRAVATAR_DEFAULT_IMAGE=${VITE_GRAVATAR_DEFAULT_IMAGE}
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim AS runtime

# Two PlantUML releases ship in the image. Both are unmodified release assets
# published by the PlantUML project, and their version + digest are pinned here
# so a rebuild can never silently pick up a different artifact.
#
#   * PLANTUML_LEGACY  the current renderer default (compose still points at
#                      /opt/plantuml/plantuml.jar, which symlinks to it).
#                      PlantUML stopped publishing the -pdf artifact after
#                      1.2026.3, and it is the only build with batik-all shaded
#                      in, which the `<latex>` tag needs (ConverterSvg). Without
#                      it LaTeX labels silently render as un-typeset text.
#                      See docs/repro/latex-edge-labels/README.md.
#   * PLANTUML_CURRENT newest stable release, offered for selection. It is the
#                      plain jar (no Batik), so `<latex>` labels are not
#                      typeset with it; the registry records supports_latex=0.
#
# The jars are separate files and are always executed in their own JVM
# (`java -jar <one jar>`), so they cannot clash on the classpath.
ARG PLANTUML_LEGACY_VERSION=1.2026.3
ARG PLANTUML_LEGACY_SHA256=125326bc2d87f0d458c1c118e6822aa3b7ec88a0090590cda911573afda8e481
ARG PLANTUML_CURRENT_VERSION=1.2026.10
ARG PLANTUML_CURRENT_SHA256=e9bc9e6b2eb715e8c0c929f3dcb5fc1923be13f37599b09c293c66d354e88686

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PLANTPAD_STATIC_DIR=/app/static \
    PLANTPAD_DATA_DIR=/data \
    PLANTPAD_PLANTUML_JAR_PATH=/opt/plantuml/plantuml.jar \
    PLANTPAD_PLANTUML_JAR_DIR=/opt/plantuml/jars \
    PLANTPAD_JAVA_BINARY=java

RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-21-jre-headless graphviz curl ca-certificates texlive-xetex \
       libpango-1.0-0 libpangoft2-1.0-0 libharfbuzz-subset0 fonts-dejavu-core \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /opt/plantuml/jars /data/diagrams /data/includes /data/themes /data/exports \
    && curl -fsSL -o /opt/plantuml/jars/plantuml-pdf-${PLANTUML_LEGACY_VERSION}.jar \
         https://github.com/plantuml/plantuml/releases/download/v${PLANTUML_LEGACY_VERSION}/plantuml-pdf-${PLANTUML_LEGACY_VERSION}.jar \
    && curl -fsSL -o /opt/plantuml/jars/plantuml-${PLANTUML_CURRENT_VERSION}.jar \
         https://github.com/plantuml/plantuml/releases/download/v${PLANTUML_CURRENT_VERSION}/plantuml-${PLANTUML_CURRENT_VERSION}.jar \
    && printf '%s  %s\n%s  %s\n' \
         "${PLANTUML_LEGACY_SHA256}" "/opt/plantuml/jars/plantuml-pdf-${PLANTUML_LEGACY_VERSION}.jar" \
         "${PLANTUML_CURRENT_SHA256}" "/opt/plantuml/jars/plantuml-${PLANTUML_CURRENT_VERSION}.jar" \
       | sha256sum -c - \
    && ln -s jars/plantuml-pdf-${PLANTUML_LEGACY_VERSION}.jar /opt/plantuml/plantuml.jar

# GPL-3.0-or-later: the license text travels with the unmodified PlantUML jars.
# Provenance (versions, source URLs, digests) is in docs/third-party-plantuml.md.
COPY deploy/third-party/plantuml/COPYING /opt/plantuml/COPYING-plantuml.txt

WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=frontend-build /app/frontend/dist ./static

EXPOSE 3000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "3000"]

# ---------------------------------------------------------------------------
# MCP service (streamable HTTP), target `mcp`.
#
# Built from the runtime stage so it inherits the pinned PlantUML jars, the Java
# runtime and backend/requirements.txt — the MCP tools render with the exact same
# pipeline as the web app, which is why the host cannot run this server (no jar).
#
# It deliberately holds no application secrets: no PLANTPAD_JWT_SECRET, no OAuth
# client secrets, no SMTP/Signal/R2 credentials. Caller identity comes from the
# PlantPad bearer token, validated against the web app's /api/auth/session
# (PLANTPAD_MCP_INTROSPECT_URL), so the only ingestible data is the shared /data
# volume. See docs/mcp-exposure.md and docs/mcp-deployment.md.
FROM runtime AS mcp

# backend/ must sit where plantpad_mcp.plantpad.backend_dir() looks for it
# (REPO_ROOT/backend, i.e. /app/backend), not at /app/app like the web runtime.
COPY backend/app ./backend/app
COPY mcp_server/requirements.txt ./mcp-requirements.txt
COPY deploy/mcp/constraints.txt ./mcp-constraints.txt
RUN pip install --no-cache-dir -r ./mcp-requirements.txt -c ./mcp-constraints.txt
COPY mcp_server ./mcp_server

ENV PYTHONPATH=/app/mcp_server \
    PLANTPAD_MCP_STORAGE_ROOT=/data \
    PLANTPAD_MCP_RENDER_OUTPUT_DIR=/data/renders \
    PLANTPAD_MCP_LOG_LEVEL=INFO

# 3100, not 3000: a misrouted tunnel rule must never be able to reach the web app.
EXPOSE 3100
CMD ["python", "-m", "plantpad_mcp", "--transport", "http"]

# Default target. Docker builds the LAST stage when no --target is given, and
# for years that was `runtime`; keep it that way so a bare `docker build .` (or
# a compose file whose `build:` block omits `target:`) still produces the web
# app and not the MCP service. Compose files also pass `target: runtime`
# explicitly — both guards exist because getting this wrong silently replaces
# `plantpad:local` with an image that runs `python -m plantpad_mcp`.
FROM runtime AS web

