import { createApp } from 'vue';
import App from './App.vue';
import { installSound } from './audio/sound';
import './fonts';
import { i18n } from './i18n';
import { listenForInstallOffer } from './install';
import { installThemeColor } from './theme';
import './style.css';
import './styles/blocky.css';

installSound();
listenForInstallOffer();
installThemeColor();
// Safari on iOS shows buttons' :active (pressed) look only on pages that listen for touches.
document.addEventListener('touchstart', () => {}, { passive: true });
createApp(App).use(i18n).mount('#app');
