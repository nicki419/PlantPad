FROM node:20-bookworm-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm install
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim AS runtime
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PLANTPAD_STATIC_DIR=/app/static \
    PLANTPAD_DATA_DIR=/data \
    PLANTPAD_PLANTUML_JAR_PATH=/opt/plantuml/plantuml.jar \
    PLANTPAD_JAVA_BINARY=java

# The plain plantuml-<version>.jar release omits Batik, which the `<latex>` tag needs
# to convert a typeset formula to SVG (ConverterSvg). Without it LaTeX labels render
# as un-typeset fallback text with no visible error. plantuml-pdf-<version>.jar is the
# same PlantUML build with batik-all shaded in; ordinary diagrams render identically.
# See docs/repro/latex-edge-labels/README.md.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openjdk-21-jre-headless graphviz curl ca-certificates texlive-xetex \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /opt/plantuml /data/diagrams /data/includes /data/themes /data/exports \
    && curl -fsSL -o /opt/plantuml/plantuml.jar https://github.com/plantuml/plantuml/releases/download/v1.2026.3/plantuml-pdf-1.2026.3.jar

WORKDIR /app
COPY backend/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir -r requirements.txt
COPY backend/app ./app
COPY --from=frontend-build /app/frontend/dist ./static

EXPOSE 3000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "3000"]
