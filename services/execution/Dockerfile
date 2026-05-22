FROM python:3.12-slim
WORKDIR /app
COPY services/execution/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY shared/ /app/shared/
COPY services/execution/ /app/services/execution/
ENV PYTHONPATH=/app/shared/python:/app
CMD ["python", "-m", "services.execution.main"]
