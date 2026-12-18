FROM python:3.12-alpine
COPY adsb_proxy.py /
ENV HOST=0.0.0.0 PORT=8787
CMD ["python3", "-u", "/adsb_proxy.py"]
