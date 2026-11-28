// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// pdf.js is shipped as plain-text assets (assets/pdfjs/*.txt) and loaded into a WebView only when a
// PDF statement is imported, instead of being parsed as part of the app's JavaScript bundle.
config.resolver.assetExts.push('txt');

module.exports = config;
