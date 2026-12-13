const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);

// Metro matches jose's "import" condition and loads the Node build. The phone
// needs the browser build, which uses the WebCrypto the Privy polyfill installs.
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName === 'jose' && platform !== 'web') {
    const josePackage = require.resolve('jose/package.json', {
      paths: [path.dirname(context.originModulePath)],
    });
    return {
      filePath: path.join(path.dirname(josePackage), 'dist/browser/index.js'),
      type: 'sourceFile',
    };
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;
