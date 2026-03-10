const { InstagramScraper } = require('@aduptive/instagram-scraper');
const { S3Client, PutObjectCommand } = require('@aws-sdk/client-s3');
const axios = require('axios');
const fs = require('fs').promises;
const path = require('path');
const { v4: uuidv4 } = require('uuid');
require('dotenv').config();

// Helper to extract username from instagram.com/username using URL
const extractUsername = (url) => {
  try {
    // Basic validation
    if (!url.includes('instagram.com/')) {
      return url.replace(/[@#]/g, ''); // Assume they passed the username directly
    }
    const parsedUrl = new URL(url);
    const pathParts = parsedUrl.pathname.split('/').filter(p => p.length > 0);
    return pathParts[0];
  } catch (error) {
    throw new Error('Invalid Instagram URL');
  }
};

/**
 * Downloads a file from a URL as a buffer
 */
const downloadFile = async (url) => {
  const response = await axios({
    url,
    method: 'GET',
    responseType: 'arraybuffer'
  });
  return response.data;
};

/**
 * Uploads a buffer to S3
 */
const uploadToS3 = async (buffer, filename, contentType) => {
  const bucket = process.env.S3_BUCKET_NAME || process.env.S3_BUCKET;
  const { AWS_REGION, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_S3_ENDPOINT } = process.env;
  
  if (!bucket || !AWS_REGION || !AWS_ACCESS_KEY_ID || !AWS_SECRET_ACCESS_KEY) {
     const missing = [];
     if (!bucket) missing.push('S3_BUCKET');
     if (!AWS_REGION) missing.push('AWS_REGION');
     if (!AWS_ACCESS_KEY_ID) missing.push('AWS_ACCESS_KEY_ID');
     if (!AWS_SECRET_ACCESS_KEY) missing.push('AWS_SECRET_ACCESS_KEY');
     
     console.warn(`S3 credentials not fully configured. Missing: ${missing.join(', ')}. Simulating upload.`);
     return `https://dummy-s3-url.com/${filename}`;
  }

  const s3Config = {
    region: AWS_REGION,
    credentials: {
      accessKeyId: AWS_ACCESS_KEY_ID,
      secretAccessKey: AWS_SECRET_ACCESS_KEY,
    }
  };

  // If a custom endpoint is provided (like Vultr Object Storage)
  if (AWS_S3_ENDPOINT) {
    s3Config.endpoint = AWS_S3_ENDPOINT;
    // With custom endpoints it is usually best to force path style
    // s3Config.forcePathStyle = true; 
  }

  const s3Client = new S3Client(s3Config);

  const uploadParams = {
    Bucket: bucket,
    Key: `instasip/${filename}`, // Organize in a folder
    Body: buffer,
    ContentType: contentType,
    // Add ACL if your bucket allows public read (optional, removed for security by default in newer AWS accounts)
    // ACL: 'public-read' 
  };

  await s3Client.send(new PutObjectCommand(uploadParams));

  // Construct and return the URL
  if (AWS_S3_ENDPOINT) {
     return `${AWS_S3_ENDPOINT.replace(/\/$/, '')}/${bucket}/instasip/${filename}`;
  }
  return `https://${bucket}.s3.${AWS_REGION}.amazonaws.com/instasip/${filename}`;
};

/**
 * Background task to orchestrate scraping, downloading, and uploading.
 */
exports.startScrapingJob = async (jobId, url, jobsMap) => {
  const job = jobsMap[jobId];
  try {
    const username = extractUsername(url);
    job.message = `Extracted username: ${username}. Starting scraper...`;
    job.progress = 10;
    
    // Ensure local downloads directory exists
    const downloadsDir = path.join(process.cwd(), 'downloads', username);
    await fs.mkdir(downloadsDir, { recursive: true });

    const scraper = new InstagramScraper({
      maxRetries: 3,
      minDelay: 15000, // 15s to avoid rate limits
      maxDelay: 30000, // 30s to avoid rate limits
    });

    // Step 1: Scrape
    job.status = 'scraping';
    job.message = `Fetching last 20 posts from @${username}...`;
    const results = await scraper.getPosts(username, 20);

    if (!results.success) {
      throw new Error(`Failed to scrape profile: ${results.error}`);
    }

    const posts = results.posts || [];
    if (posts.length === 0) {
      job.message = 'No posts found on this profile.';
      job.status = 'completed';
      job.progress = 100;
      return;
    }

    job.message = `Found ${posts.length} posts. Starting download and upload...`;
    job.progress = 30;
    job.status = 'processing';

    const s3Links = [];
    const stepSize = 70 / posts.length; // Remaining 70% progress to be divided by posts length

    // Helper function for random delay
    const delay = (ms) => new Promise(resolve => setTimeout(resolve, ms));

    // Step 2 & 3: Download and Upload sequentially (could be parallelized but sequential is safer for rate limits and memory)
    for (let i = 0; i < posts.length; i++) {
        const post = posts[i];
        try {
           job.message = `Processing post ${i+1}/${posts.length}...`;
           
           // We prioritize high-resolution image or video display URL
           const mediaUrl = post.display_url; 
           if (!mediaUrl) continue;

           // Download
           const buffer = await downloadFile(mediaUrl);

           // Detect basic content type from URL or fallback
           const isVideo = post.is_video;
           const ext = isVideo ? '.jpg' : '.jpg'; // Note: display_url is typically the thumbnail for a video.
           const contentType = 'image/jpeg';
           
           // Ensure timestamp exists, otherwise fallback to index or unique id
           const timeStampStr = post.timestamp ? post.timestamp.toString() : uuidv4().substring(0,8);
           
           const filenameS3 = `${username}_${post.shortcode}_${timeStampStr}${ext}`;
           const filenameLocal = `${timeStampStr}${ext}`;

           // Save Local
           const localFilePath = path.join(downloadsDir, filenameLocal);
           await fs.writeFile(localFilePath, buffer);

           // Upload S3
           const s3Url = await uploadToS3(buffer, filenameS3, contentType);
           
           s3Links.push({
               id: post.id,
               shortcode: post.shortcode,
               url: s3Url,
               localPath: localFilePath,
               isVideo: post.is_video,
               caption: post.caption?.substring(0, 50) + '...' // truncate caption
           });
           
           // RATE LIMITING: Add a random delay between 15 and 30 seconds
           if (i < posts.length - 1) { // Don't delay after the last post
             const sleepTime = Math.floor(Math.random() * (30000 - 15000 + 1)) + 15000;
             job.message = `Waiting ${Math.round(sleepTime/1000)}s to avoid rate limits...`;
             await delay(sleepTime);
           }
           
        } catch (err) {
            console.error(`Error processing post ${post.shortcode}:`, err.message);
            // We continue processing even if one fails
        } finally {
            job.progress += stepSize;
        }
    }

    job.status = 'completed';
    job.message = `Successfully uploaded ${s3Links.length} items to S3.`;
    job.mediaUrls = s3Links;
    job.progress = 100;

  } catch (err) {
    job.status = 'failed';
    job.error = err.message;
    console.error('Scraping Error:', err);
  }
};
