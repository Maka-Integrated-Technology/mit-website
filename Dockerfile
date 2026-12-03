FROM node:20-alpine AS development-dependencies-env
COPY . /app
WORKDIR /app
RUN npm ci

FROM node:20-alpine AS production-dependencies-env
COPY ./package.json package-lock.json /app/
WORKDIR /app
RUN npm ci --omit=dev

FROM node:20-alpine AS build-env
COPY . /app/
COPY --from=development-dependencies-env /app/node_modules /app/node_modules
WORKDIR /app
# .dockerignore excludes .env.*, so pass the public origin explicitly.
ARG VITE_SITE_URL=https://makatechlimited.com
ENV VITE_SITE_URL=$VITE_SITE_URL
# Set with --build-arg VITE_BOOTCAMP_REGISTRATION_URL=<Apps Script /exec URL>.
# Without it the bootcamp form is disabled in the built site.
ARG VITE_BOOTCAMP_REGISTRATION_URL=
ENV VITE_BOOTCAMP_REGISTRATION_URL=$VITE_BOOTCAMP_REGISTRATION_URL
# Paystack PUBLIC key (pk_test_... or pk_live_...). Without it the bootcamp
# payment button reports that online payment is unavailable.
ARG VITE_PAYSTACK_PUBLIC_KEY=
ENV VITE_PAYSTACK_PUBLIC_KEY=$VITE_PAYSTACK_PUBLIC_KEY
RUN npm run build

FROM node:20-alpine
COPY ./package.json package-lock.json /app/
COPY --from=production-dependencies-env /app/node_modules /app/node_modules
COPY --from=build-env /app/build /app/build
WORKDIR /app
EXPOSE 3000
CMD ["npm", "run", "start"]
