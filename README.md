# React + Vite

## Run Grovia locally

Start the API backend and Vite frontend in separate terminals:

```sh
npm run server
npm run dev
```

The frontend proxies `/api` requests to `http://localhost:5000` in development. Set `API_PROXY_TARGET` if your backend runs on a different local address. For a separately hosted backend, set `VITE_API_URL` to its base URL when building the frontend.

## Demo checkout deployment

The checkout uses simulated UPI QR confirmation and cash demo orders. It does not use a payment gateway or payment credentials. Set `PUBLIC_APP_URL` on the backend to the deployed frontend origin so phone-scanned QR codes open Grovia. Set `ALLOWED_ORIGINS` to the same frontend origin. Run `npm run migrate` once after checking the target database; the additive SQL migrations create order, payment, and invoice structures without deleting product records.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend using TypeScript with type-aware lint rules enabled. Check out the [TS template](https://github.com/vitejs/vite/tree/main/packages/create-vite/template-react-ts) for information on how to integrate TypeScript and Oxlint's TypeScript related rules in your project.
