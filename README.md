<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/83713dd2-d627-4928-b0b4-739717a32a0d

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Checklist pós-deploy (Firebase Hosting)

Se o sync com Google Sheets/Drive falhar logo após publicar em um domínio novo:

1. Google Cloud > Credenciais > ID do cliente OAuth: adicione em *Origens JavaScript autorizadas* `https://listapiloto2027.web.app` e `https://listapiloto2027.firebaseapp.com`.
2. Firebase > Authentication > Configurações > Domínios autorizados: confirme os mesmos domínios.
3. Chave de API (`apiKey` do `firebase-applet-config.json`): se tiver restrição de referenciador, inclua os domínios e habilite Google Sheets API e Drive API.
4. Entre com a conta institucional e clique em Autorizar Google (o token dura ~1h).
5. Feche e reabra o PWA para o Service Worker `candelario-pwa-v13` assumir.
