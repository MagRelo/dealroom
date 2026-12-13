const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '..');
const protocolRoot = path.resolve(workspaceRoot, 'protocol');

const config = getDefaultConfig(projectRoot);

// The phone imports @dealroom/protocol/envelope. Watch only protocol/, not
// the rest of the workspace.
config.watchFolders = [protocolRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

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
