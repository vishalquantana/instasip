const express = require('express');
const router = express.Router();
const scraperService = require('../services/scraperService');

// In-memory store for tracking scraping jobs (for PoC purposes)
const jobs = {};

/**
 * POST /api/scrape
 * Body: { url: "https://instagram.com/username" }
 * Returns: { jobId: "uuid" }
 */
router.post('/scrape', (req, res) => {
  const { url } = req.body;
  
  if (!url) {
    return res.status(400).json({ error: 'Instagram URL is required' });
  }

  // Generate a unique job ID
  const { v4: uuidv4 } = require('uuid');
  const jobId = uuidv4();

  // Initialize job in tracking system
  jobs[jobId] = {
    id: jobId,
    status: 'starting',
    message: 'Initializing scraper...',
    progress: 0,
    mediaUrls: [],
    error: null,
    createdAt: new Date().toISOString()
  };

  // Start the background scraping task
  scraperService.startScrapingJob(jobId, url, jobs).catch(err => {
    console.error(`Error in scraping job ${jobId}:`, err);
    if (jobs[jobId]) {
      jobs[jobId].status = 'failed';
      jobs[jobId].error = err.message || 'An unknown error occurred';
    }
  });

  // Return the job ID immediately to the client
  return res.status(202).json({ 
    message: 'Scraping job started successfully', 
    jobId 
  });
});

/**
 * GET /api/status/:jobId
 * Returns the current status of the job
 */
router.get('/status/:jobId', (req, res) => {
  const { jobId } = req.params;
  const job = jobs[jobId];

  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  return res.json(job);
});

/**
 * GET /api/config
 * Returns public configuration like the S3 bucket URL to verify .env loaded
 */
router.get('/config', (req, res) => {
  const bucket = process.env.S3_BUCKET_NAME || process.env.S3_BUCKET;
  const region = process.env.AWS_REGION;
  const endpoint = process.env.AWS_S3_ENDPOINT;
  const keyId = process.env.AWS_ACCESS_KEY_ID;
  const secretKey = process.env.AWS_SECRET_ACCESS_KEY;
  
  if (bucket && region && keyId && secretKey) {
    let s3BaseUrl = `https://${bucket}.s3.${region}.amazonaws.com`;
    if (endpoint) {
      s3BaseUrl = `${endpoint.replace(/\/$/, '')}/${bucket}`;
    }
    return res.json({ configured: true, s3BaseUrl, bucket, region });
  } else {
    return res.json({ configured: false, message: 'S3 Credentials missing in .env' });
  }
});

module.exports = router;
