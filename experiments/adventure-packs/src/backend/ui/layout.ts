import { html } from "hono/html";
import type { HtmlEscapedString } from "hono/utils/html";
import type { User } from "../schemas.js";

export function page(title: string, content: HtmlEscapedString | Promise<HtmlEscapedString>, user?: User) {
  return html`<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <meta name="color-scheme" content="light dark"><title>${title} | Adventure Packs</title>
    <link rel="stylesheet" href="/assets/player.css"><script src="/assets/forms.js" defer></script>
    </head><body><a class="skip" href="#main">Skip to content</a>
    <header><a class="brand" href="/">Adventure Packs</a><nav aria-label="Main">
    <a href="/">Explore</a>${user ? html`<a href="/journal">My journal</a><a href="/account">Account</a>
      <form data-api="/api/auth/logout" data-next="/" data-logout><button class="quiet">Sign out</button><span role="alert"></span></form>`
      : html`<a href="/signin">Sign in</a>`}</nav></header>
    <main id="main" tabindex="-1"><noscript><p>JavaScript is needed to save account and assessment forms. Lessons and previews remain readable.</p></noscript>${content}</main>
    <footer><p>Original practice for adults 18+. Not affiliated with USCI or any certification provider.</p>
    <a href="/about">About this local preview and your data</a></footer></body></html>`;
}

export function apiForm(endpoint: string, next: string, label: string, fields: HtmlEscapedString | Promise<HtmlEscapedString>) {
  return html`<form method="post" data-api="${endpoint}" data-next="${next}">${fields}
    <button type="submit">${label}</button><p role="alert" class="form-status"></p></form>`;
}
