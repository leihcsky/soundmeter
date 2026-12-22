# Sound Meter - Online Decibel Meter

A professional online sound meter (decibel meter) for real-time environmental noise detection and measurement.

**Live Site:** https://realtimesoundmeter.org

## 🎯 Features

- **Real-Time Sound Detection**: Measures ambient noise levels in decibels (dB) using your device's microphone
- **Visual Indicators**: Color-coded display showing noise levels from quiet to dangerous
- **Health Information**: Comprehensive guide on noise pollution and its health impacts
- **Responsive Design**: Optimized for both desktop and mobile devices
- **Apple-Style UI**: Clean, modern interface with smooth animations
- **SEO Optimized**: Proper HTML structure with H1/H2 tags, meta tags, and canonical URLs
- **Privacy-Focused**: All audio processing happens locally in your browser

## 🎨 Noise Level Categories

- **0-40 dB** (Green) - Quiet: Safe and comfortable environment
- **40-60 dB** (Blue) - Moderate: Normal conversation levels
- **60-80 dB** (Yellow) - Loud: May cause fatigue
- **80-100 dB** (Red) - Harmful: Risk of hearing damage
- **100+ dB** (Dark Red) - Dangerous: Immediate hearing risk

## 🚀 How to Use

1. Open `index.html` in a modern web browser
2. Click "Start Measuring" button
3. Allow microphone access when prompted
4. View real-time decibel readings and noise level classification

## 🛠️ Technical Stack

- **HTML5**: Semantic markup with SEO optimization
- **Tailwind CSS**: Utility-first CSS framework via CDN
- **JavaScript**: Web Audio API for sound detection and analysis
- **Responsive Design**: Mobile-first approach with Tailwind breakpoints

## CSS 缓存版本参数

生产页面通过 `/css/style.css` 加载构建后的样式。Cloudflare 等 CDN 可能按 URL 缓存该文件。

约定：

1. 引用构建 CSS 的页面使用统一查询参数，当前为 `/css/style.css?v=20261222p4b4`。
2. 修改 `src/input.css`、重新执行 `npm run build`，或提交新的 `css/style.css` 后，必须同步更新 CSS 版本参数。
3. 更新时替换已有 `?v=` 值，不要重复追加第二个版本参数。
4. JavaScript 版本参数独立维护。仅改 CSS 时，不要改动现有 JS `?v=`。
5. 发布后确认正式环境页面请求的是新的 CSS URL，而不是旧的无版本地址或旧版本参数。

## 📱 Browser Compatibility

Works on all modern browsers that support:
- Web Audio API
- getUserMedia API
- ES6+ JavaScript

Recommended browsers:
- Chrome/Edge 80+
- Firefox 75+
- Safari 13+
- Mobile browsers (iOS Safari, Chrome Mobile)

## 🔒 Privacy & Security

- No audio is recorded or transmitted
- All processing happens locally in your browser
- Microphone access is only used for real-time measurement
- No data is collected or stored

## 📊 SEO Features

- Optimized meta tags and descriptions
- Canonical URL implementation
- Structured heading hierarchy (H1, H2)
- Open Graph tags for social sharing
- Semantic HTML5 elements
- Mobile-friendly and fast loading

## 🌍 Multi-Language Support

The codebase is structured to support multiple languages. Currently displays English content.

## 📝 License

© 2025 RealtimeSoundMeter.org. All rights reserved.

## 🤝 Support

For issues or questions, please contact through the website.

