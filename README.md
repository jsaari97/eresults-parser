# eResults Parser

Unofficial HTML to JSON parser for eResults. Tested with eResults Lite 3 and 4.

![circleci](https://img.shields.io/circleci/build/github/jsaari97/eresults-parser/master)

## Features

- eResults Lite 3 and 4 support.
- Automatically detects if results or splits.
- Outputs easy to read JSON.

## Usage

### Requests

```http
GET /?url=https://domain.test/index.html
```

| Parameter | Type     | Description                         |
| :-------- | :------- | :---------------------------------- |
| `url`     | `string` | **Required**. Url to html document. |

### Responses

Use an HTTP or HTTPS URL with a domain name and the default port. Encode the URL as one query parameter. The maximum length after decoding is 2048 characters. The Worker rejects IP addresses, single-label names, common local suffixes, credentials, and redirects.

The source must return HTML (`text/html`) within 10 seconds. The maximum file size is 5 MiB. GET and HEAD share a cache entry for one hour. The public API permits all browser origins. The rate limit is 60 requests per minute per client IP address at each Cloudflare location.

Domain checks do not check DNS answers. Keep network restrictions on access to private addresses if you run this service outside Cloudflare.

GET returns JSON. HEAD returns headers only. A successful response has status `200`. Errors include `400` (invalid URL), `403` (blocked URL), `405` (unsupported method), `429` (rate limit), and `502` (download or document error).

#### Result document response:

```javascript
{
  "results": [{
    "participants": [{
      "association": string | null,
      "diff": number | null,
      "name": string,
      "position": number | null,
      "time": string | null
    }],
    "statistics": {
      "started": number,
      "exited": number,
      "disqualified": number
    },
    "route": {
      "length": number,
      "name": string
    }
  }],
  "routes": [{
    "length": number,
    "name": string
  }],
  "title": string
}
```

#### Splits document response:

```javascript
{
  "results": [{
    "participants": [{
      "increments": [
        {
          "rank": number,
          "time": string,
          "diff": number,
        } | null
      ],
      "name": string,
      "position": number | null,
      "splits": [
        {
          "rank": number,
          "time": string,
          "diff": number,
        } | null
      ],
      "time": string | null
    }],
    "statistics": {
      "started": number,
      "exited": number,
      "disqualified": number
    },
    "route": {
      "length": number,
      "name": string
    }
  }],
  "routes": [{
    "length": number,
    "name": string
  }],
  "title": string
}
```

## Development

### Requirements

- Node.js version 18 or higher

Clone the repository and install the package dependencies using the following command:

```bash
$ npm install
```

### Code checks

Run `npm run lint` to check the code with Oxlint.
Run `npm run format:check` to check the format with Oxfmt.
Use `npm run format` to apply the formatting changes.

### Unit Tests

Vitest runs the tests in the Cloudflare Workers runtime.

To run tests locally, run the following command:

```bash
$ npm test
```

---

## License

MIT
