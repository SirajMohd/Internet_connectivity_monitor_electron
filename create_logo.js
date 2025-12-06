// Simple script to create a basic logo PNG using canvas
const fs = require('fs');
const path = require('path');

// Use a simple SVG-to-PNG approach or just create SVG directly
const svgLogo = `<?xml version="1.0" encoding="UTF-8"?>
<svg width="256" height="256" viewBox="0 0 256 256" xmlns="http://www.w3.org/2000/svg">
  <!-- Background circle -->
  <circle cx="128" cy="128" r="120" fill="#0b84ff" opacity="0.1"/>
  
  <!-- Outer ring (signal) -->
  <circle cx="128" cy="128" r="100" fill="none" stroke="#0b84ff" stroke-width="3" opacity="0.3"/>
  
  <!-- Middle ring -->
  <circle cx="128" cy="128" r="75" fill="none" stroke="#0b84ff" stroke-width="3" opacity="0.6"/>
  
  <!-- Inner filled circle (signal dot) -->
  <circle cx="128" cy="128" r="45" fill="#0b84ff"/>
  
  <!-- Checkmark inside -->
  <g transform="translate(128, 128)">
    <path d="M -15 0 L -5 10 L 15 -10" stroke="white" stroke-width="6" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  
  <!-- Optional: small indicator dots (connectivity status) -->
  <circle cx="200" cy="70" r="8" fill="#28a745"/>
</svg>`;

const assetsDir = path.join(__dirname, 'assets');
if (!fs.existsSync(assetsDir)) {
  fs.mkdirSync(assetsDir, { recursive: true });
}

// Write SVG
fs.writeFileSync(path.join(assetsDir, 'logo.svg'), svgLogo);
console.log('✓ Logo SVG created at assets/logo.svg');

// For icon.png, we'd need a PNG library. For now, output the SVG path for electron-builder to convert.
console.log('Note: electron-builder will automatically convert icon.svg to platform-specific icons.');
console.log('Place icon.svg in the assets/ directory.');
