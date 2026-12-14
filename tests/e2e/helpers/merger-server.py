"""Isolated API and worker used only by the merger's real browser test."""
import os
import sys
import tempfile
import threading
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

with tempfile.TemporaryDirectory(prefix='wavecut-merger-test-') as directory:
    os.environ['WAVECUT_DATA'] = directory
    os.environ['REDIS_URL'] = ''
    os.environ.pop('S3_BUCKET', None)
    import uvicorn
    from backend.main import app
    from backend import db
    from backend.worker import run_job
    db.init()
    stop = threading.Event()
    def work():
        while not stop.wait(.05):
            job = db.take()
            if job:
                run_job(job)
    worker = threading.Thread(target=work)
    worker.start()
    server = uvicorn.Server(uvicorn.Config(app, host='127.0.0.1', port=int(sys.argv[1]), log_level='warning'))
    @app.post('/__test_shutdown')
    def shutdown():
        server.should_exit = True
        return {'ok': True}
    try:
        server.run()
    finally:
        stop.set(); worker.join(timeout=30)
