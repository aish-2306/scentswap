FROM python:3.10-slim

WORKDIR /app

# Install lightweight serving-only dependencies (no PyTorch/DGL needed at runtime)
COPY requirements-deploy.txt .
RUN pip install --no-cache-dir -r requirements-deploy.txt

# Copy API code and precomputed real OpenPOM/IFRA artifacts (~6.5 MB)
COPY app ./app
COPY data/full_aroma_catalog.csv ./data/full_aroma_catalog.csv
COPY data/openpom_embeddings.npy ./data/openpom_embeddings.npy
COPY data/pom_umap_2d.npy ./data/pom_umap_2d.npy
COPY data/ifra_regulations.csv ./data/ifra_regulations.csv

ENV PORT=8000
EXPOSE 8000

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
