"""serve()가 SIGTERM을 받으면 코드 0으로 끝나는지 실제 프로세스로 검사하는 기능"""
import os
from pathlib import Path
import signal
import subprocess
import sys
import unittest

ENGINE = Path(__file__).resolve().parents[1]

# 서버를 임시 포트로 띄우고, 신호 처리기 등록이 끝난 뒤(서버 생성 시점)에 ready를 출력한다.
CHILD = f"""
import sys
sys.path.insert(0, {str(ENGINE)!r})
from common import http
original = http.HTTPServer
def local_server(address, handler):
    server = original(("127.0.0.1", 0), handler)
    print("ready", flush=True)
    return server
http.HTTPServer = local_server
http.serve({{}})
"""


@unittest.skipUnless(os.name == "posix", "SIGTERM 처리는 리눅스 컨테이너 기준으로 검사한다")
class ShutdownTests(unittest.TestCase):
    def test_sigterm_exits_with_code_zero(self):
        child = subprocess.Popen([sys.executable, "-c", CHILD], stdout=subprocess.PIPE, text=True)
        self.addCleanup(child.kill)
        self.assertEqual(child.stdout.readline().strip(), "ready")
        child.send_signal(signal.SIGTERM)
        # 처리기가 없으면 신호로 죽어 -15가 된다. Kubernetes에서는 이 경우 Pod가 Error로 보인다.
        self.assertEqual(child.wait(timeout=5), 0)
        child.stdout.close()


if __name__ == "__main__":
    unittest.main()
