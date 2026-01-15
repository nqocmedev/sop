# TVNQ Shop Pro (Demo)

A full-stack demo that **keeps your current UI look** (Inter font + gradient background) and adds:
- User registration / login (JWT)
- Wallet balance
- Top-up (sandbox/mock flow)
- Cart + checkout (deduct wallet balance)
- Admin CRUD can be added next (template already has admin UI in HTML; keep as a separate flow)

## Quick start
```bash
npm install
npm run dev
```
Open: http://localhost:3000

## Env
Create a `.env` file (optional):
```
PORT=3000
JWT_SECRET=change-me
```

## IMPORTANT (Production)
Real integrations with MoMo/VNPAY/banks require:
- Merchant contracts
- Official APIs + keys
- HTTPS + webhook/IPN verification + idempotency + reconciliation
- KYC/AML considerations depending on model

This repo provides a **safe demo** flow that you can later swap to real providers.
