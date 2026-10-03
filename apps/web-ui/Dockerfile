FROM node:20-slim

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm install --registry=https://registry.npmjs.org

COPY . .

EXPOSE 5176

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0"]