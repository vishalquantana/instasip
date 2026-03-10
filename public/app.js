document.addEventListener('DOMContentLoaded', () => {
    const form = document.getElementById('scrapeForm');
    const input = document.getElementById('urlInput');
    const submitBtn = document.getElementById('submitBtn');
    
    const statusContainer = document.getElementById('statusContainer');
    const statusTitle = document.getElementById('statusTitle');
    const statusBadge = document.getElementById('statusBadge');
    const statusMessage = document.getElementById('statusMessage');
    const progressBar = document.getElementById('progressBar');
    
    const galleryContainer = document.getElementById('galleryContainer');
    const mediaGrid = document.getElementById('mediaGrid');
    
    const configStatus = document.getElementById('configStatus');
    
    let pollInterval = null;

    // Fetch config on load
    fetch('/api/config')
      .then(res => res.json())
      .then(config => {
        if (config.configured) {
          configStatus.innerHTML = `✅ Connected to S3: <strong style="color:var(--accent-green)">${config.s3BaseUrl}</strong>`;
        } else {
          configStatus.innerHTML = `⚠️ <strong style="color:var(--accent-red)">Missing S3 Credentials</strong>. Simulating uploads only.`;
        }
      })
      .catch(err => {
        configStatus.innerHTML = `⚠️ Error checking S3 configuration.`;
      });

    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const url = input.value.trim();
        if(!url) return;

        // Reset UI
        submitBtn.disabled = true;
        submitBtn.textContent = 'Processing...';
        statusContainer.classList.remove('hidden');
        galleryContainer.classList.add('hidden');
        mediaGrid.innerHTML = '';
        progressBar.style.width = '0%';
        renderedCount = 0; // Reset for new jobs
        updateStatusBadge('starting', 'Initializing Pipeline');
        statusMessage.textContent = 'Contacting server to start job...';
        
        try {
            const res = await fetch('/api/scrape', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json'
                },
                body: JSON.stringify({ url })
            });
            
            if(!res.ok) {
                const err = await res.json();
                throw new Error(err.error || 'Server error');
            }
            
            const data = await res.json();
            const jobId = data.jobId;
            
            // Start polling
            pollStatus(jobId);
            
        } catch (error) {
            handleError(error.message);
        }
    });

    const pollStatus = (jobId) => {
        if(pollInterval) clearInterval(pollInterval);
        
        pollInterval = setInterval(async () => {
            try {
                const res = await fetch(`/api/status/${jobId}`);
                if(!res.ok) throw new Error('Status polling failed');
                
                const job = await res.json();
                
                // Update UI based on job state
                progressBar.style.width = `${job.progress}%`;
                statusMessage.textContent = job.message;
                updateStatusBadge(job.status, job.status.toUpperCase());
                
                // Progressively render gallery items as they come in
                if (job.mediaUrls && job.mediaUrls.length > 0) {
                    renderGallery(job.mediaUrls);
                }
                
                if (job.status === 'completed') {
                    clearInterval(pollInterval);
                    submitBtn.disabled = false;
                    submitBtn.textContent = 'Pipelinify ⚡';
                } else if (job.status === 'failed') {
                    clearInterval(pollInterval);
                    handleError(job.error || 'Job failed');
                }
                
            } catch (error) {
                clearInterval(pollInterval);
                handleError('Communication with server lost');
            }
        }, 1500); // Poll every 1.5s
    };

    const updateStatusBadge = (status, text) => {
        statusBadge.textContent = text;
        statusBadge.className = `badge status-${status}`;
        statusTitle.textContent = `Job Status: ${status}`;
    };

    const handleError = (msg) => {
        updateStatusBadge('failed', 'Error');
        statusMessage.textContent = msg;
        statusMessage.style.color = 'var(--accent-red)';
        progressBar.style.backgroundColor = 'var(--accent-red)';
        submitBtn.disabled = false;
        submitBtn.textContent = 'Pipelinify ⚡';
    };

    let renderedCount = 0; // Keep track of rendered items

    const renderGallery = (items) => {
        if(!items || items.length === 0) return;
        
        galleryContainer.classList.remove('hidden');
        
        // Only append new items
        for (let i = renderedCount; i < items.length; i++) {
            const item = items[i];
            const card = document.createElement('div');
            card.className = 'media-card';
            
            let mediaElement;
            mediaElement = `<img src="${item.url}" alt="${item.shortcode}" loading="lazy" />`;
            
            card.innerHTML = `
                ${mediaElement}
                <div class="media-info">
                    <p class="caption">${item.caption || 'No caption'}</p>
                    <a href="${item.url}" target="_blank" class="s3-link">View in S3 ↗</a>
                </div>
            `;
            
            mediaGrid.appendChild(card);
            renderedCount++;
        }
    };
});
