const downloadButton = document.querySelector('[data-download]');
const releaseLabel = document.querySelector('[data-version]');
const repository = 'JokerLiu-x/Cadence';

async function syncDownloadLink() {
  try {
    const response = await fetch(`https://api.github.com/repos/${repository}/releases/latest`, {
      signal: AbortSignal.timeout(3500),
    });
    if (!response.ok) return;
    const release = await response.json();
    if (release.draft || release.prerelease || !/^v\d+\.\d+\.\d+$/.test(release.tag_name)) return;
    const version = release.tag_name.slice(1);
    const installer = `Cadence-${version}-Windows-x64.exe`;
    const expectedUrl = `https://github.com/${repository}/releases/download/${release.tag_name}/${installer}`;
    const publishedInstaller = release.assets.find((asset) => asset.name === installer && asset.browser_download_url === expectedUrl);
    if (!publishedInstaller) return;
    downloadButton.href = expectedUrl;
    releaseLabel.textContent = `Windows 64 位 · ${version}`;
  } catch {
    // The initial link points to the last verified installer.
  }
}

void syncDownloadLink();
