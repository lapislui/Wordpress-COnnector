# API Contract

## Login

`POST /auth/login`

```json
{
  "siteUrl": "http://browser.site",
  "email": "client@example.com",
  "password": "demo123"
}
```

## Read Changes

`GET /changes?siteUrl=http://browser.site&pageUrl=http://browser.site/sample-page`

Bearer token required.

## Approve / Decline

`POST /changes/:changeId/decision`

```json
{
  "decision": "approved"
}
```

## Comment

`POST /changes/:changeId/comments`

```json
{
  "message": "Please reduce the button size."
}
```

## WordPress Pull

`GET /wordpress/changes?siteUrl=http://browser.site`

Header required:

`x-site-key: <wordpressApiKey>`

## Register Site + Client Login

`POST /developer/sites`

Bearer token required for the developer account.

```json
{
  "siteUrl": "http://browser.site",
  "siteName": "Browser Site",
  "clientEmail": "client@example.com",
  "clientPassword": "demo12345",
  "clientName": "Client Reviewer"
}
```

This returns the generated `wordpressApiKey` for the WordPress plugin and creates or updates the client login used by the browser extension.

## WordPress Discord Bridge Event

`POST /api/events`

Header required:

`x-dcb-signature: <hmac_sha256_of_raw_json_with_BRIDGE_SHARED_SECRET>`

## WordPress Discord Bridge Inbox

`GET /api/inbox?siteUrl=http://browser.site`

Header required:

`x-dcb-shared-secret: <BRIDGE_SHARED_SECRET>`
