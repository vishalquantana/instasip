# InstaSip

InstaSip is a Proof of Concept (PoC) Node.js application that automates the downloading of media from public Instagram profiles and uploads them natively to S3-compatible object storage.

## Features
- **No-Auth Scraping**: Uses `@aduptive/instagram-scraper` to pull the latest 20 posts from public accounts without requiring Instagram login credentials.
- **Automated Pipeline**: Instantly begins a pipeline of `Scraping -> Downloading -> Uploading`.
- **Local Fallback**: Saves all downloaded media locally to `downloads/{username}/` as a backup.
- **S3 / Vultr Integration**: Natively connects to any S3-compatible service (AWS, Vultr, etc.) using the AWS SDK v3.
- **Rate-Limiting**: Built-in 15-30 second delay between media processing to avoid Instagram rate limit bans.
- **Live Glassmorphism UI**: Real-time progress tracker and streaming media gallery as items are uploaded.

## Installation

1. Clone or download this repository.
2. Install the dependencies:
   ```bash
   npm install
   ```
3. Copy the example environment file:
   ```bash
   cp .env.example .env
   ```
4. Configure your `.env` with your S3 credentials (see configuration section below).

## Running the Server

Start the application with npm:
```bash
npm start
```
The server will start on `http://localhost:3000`. Open this URL in your browser to access the InstaSip interface.

## Configuration (.env)

| Variable | Description |
|----------|-------------|
| `PORT` | The port the Express server runs on (default: `3000`) |
| `S3_BUCKET` or `S3_BUCKET_NAME` | The name of your S3 bucket |
| `AWS_REGION` | The region of your S3 bucket (e.g., `us-east-1`) |
| `AWS_ACCESS_KEY_ID` | Your S3 access key |
| `AWS_SECRET_ACCESS_KEY` | Your S3 secret access key |
| `AWS_S3_ENDPOINT` | Optional. Provide this if using a custom S3 provider like Vultr (e.g., `https://del1.vultrobjects.com`) |

If credentials are not fully configured, the backend will gracefully default to a simulation mode where it logs "dummy" S3 URLs so the frontend UI does not crash.
