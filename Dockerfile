FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json next.config.ts postcss.config.mjs ./
COPY src ./src
COPY public ./public
ARG API_ORIGIN=http://api:8000
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_API_URL=
ARG CONTACT_EMAIL=
ENV API_ORIGIN=$API_ORIGIN NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL CONTACT_EMAIL=$CONTACT_EMAIL
RUN npm run build
ENV NODE_ENV=production
EXPOSE 3000
USER node
CMD ["npx", "next", "start", "--hostname", "0.0.0.0"]
