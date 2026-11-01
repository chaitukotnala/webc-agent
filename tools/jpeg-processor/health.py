"""Offline health probe: no secrets, network, customer input or diagnostic details."""
import sys
from PIL import Image, features
def healthy():
    return sys.version_info[:3]==(3,12,14) and Image.__version__=='13.0.0' and features.version('libjpeg_turbo')=='3.2.0' and features.version('littlecms2')=='2.19'
if __name__=='__main__':sys.exit(0 if healthy() else 1)
