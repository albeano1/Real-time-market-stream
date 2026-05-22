FROM python:3.12-slim
WORKDIR /app
COPY services/inference/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY shared/ /app/shared/
COPY services/inference/ /app/services/inference/
ENV PYTHONPATH=/app/shared/python:/app
CMD ["python", "-m", "services.inference.main"]
