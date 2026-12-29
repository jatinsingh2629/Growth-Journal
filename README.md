# Everday — The Growth Journal

A responsive landing page for the Everday guided growth journal.

## Deploy
This repository uses GitHub Actions to publish the static site to GitHub Pages on every push to `main`.

In the repository, open **Settings → Pages** and set **Build and deployment → Source** to **GitHub Actions**.

## Checkout status
The ₹125 checkout is a front-end demonstration only. It does not process payments or create real reservations. Before accepting orders, integrate a payment provider (such as Razorpay) using server-side order creation, payment verification, and webhooks. Never collect card or UPI credentials directly in static HTML.

The ₹125 advance is described on the page as being adjusted against the final journal price.
