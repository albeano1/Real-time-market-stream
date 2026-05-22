FROM python:3.12-slim
WORKDIR /app
COPY services/demo_feed/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY shared/ /app/shared/
COPY services/demo_feed/ /app/services/demo_feed/
ENV PYTHONPATH=/app/shared/python:/app
CMD ["python", "-m", "services.demo_feed.main"]
