const { merge } = require('webpack-merge');
const MinimizerPlugin = require('minimizer-webpack-plugin');
const common = require('./webpack.common.js');

module.exports = merge(common, {
    mode: 'production',
    optimization: {
        // Webpack's default minifier in 5.114 leaves the extension popup blank in Chromium.
        minimizer: [new MinimizerPlugin({ minify: MinimizerPlugin.terserMinify })],
    },
});
