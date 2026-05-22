.PHONY: up down logs dev train-model build smoke

up:
	docker compose up -d --build
	@echo "Feed mode from .env DATA_SOURCE (auto|live|synthetic). Change live in the dashboard Controls panel."

down:
	docker compose down

logs:
	docker compose logs -f

build:
	docker compose build

train-model:
	@test -d .venv || python3 -m venv .venv
	.venv/bin/pip install -q 'scikit-learn==1.5.2' numpy
	.venv/bin/python scripts/train_baseline.py

dev:
	docker compose up -d kafka redis kafka-init
	@echo "Infra ready. Run workers locally or: make up"

test-pipeline:
	@echo "Injecting synthetic ticks into Kafka..."
	@for i in $$(seq 1 40); do \
	  for sym in AAPL MSFT NVDA; do \
	    python3 -c "import random; sym='$$sym'; print('{\"schema_version\":1,\"symbol\":\"'+sym+'\",\"price\":'+str(round(100+random.random()*50,4))+',\"size\":10,\"timestamp\":\"2026-05-22T04:00:00+00:00\",\"source\":\"trade\"}')"; \
	  done; \
	done | docker compose exec -T kafka /opt/kafka/bin/kafka-console-producer.sh --bootstrap-server localhost:9092 --topic market.ticks
	@sleep 8
	@$(MAKE) smoke

debug-polygon:
	docker compose run --rm --no-deps -v "$(pwd)/scripts:/scripts" ingestion sh -c "pip install -q websockets && python /scripts/debug_polygon_ws.py"

smoke:
	@echo "=== Data source ==="
	@curl -sf http://localhost:4000/source | python3 -m json.tool 2>/dev/null || true
	@echo "=== Health checks ==="
	curl -sf http://localhost:4000/health && echo " API OK"
	curl -sf http://localhost:8081/health && echo " Ingestion OK"
	curl -sf http://localhost:8082/health && echo " Features OK"
	curl -sf http://localhost:8083/health && echo " Inference OK"
	curl -sf http://localhost:8084/health && echo " Execution OK"
	@echo "=== State snapshot ==="
	curl -sf http://localhost:4000/state | head -c 500
	@echo ""
