FROM python:3.12-slim
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir --root-user-action=ignore -r requirements.txt
COPY . .
ENTRYPOINT ["./entrypoint.sh"]
CMD ["serve"]
