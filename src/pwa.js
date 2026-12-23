import { registerPwa } from '../vendor/pwa.js';

export function configurePwa() {
    // Raw source and nested showcase documents remain independent of the installed app.
    if (
        window.self !== window.top ||
        new URLSearchParams(location.search).has('debug') ||
        !document.querySelector('link[rel="manifest"]')
    )
        return;

    const button = document.getElementById('install');
    let pwa;
    try {
        pwa = registerPwa({
            serviceWorker: './sw.js',
            onError: (error) => console.warn('Community PWA:', error),
            onInstallable: () => {
                button.hidden = false;
            },
        });
    } catch (error) {
        console.warn('Community PWA:', error);
        return;
    }
    window.addEventListener('appinstalled', () => {
        button.hidden = true;
    });
    button.onclick = async () => {
        if (!pwa.installable) {
            button.hidden = true;
            return;
        }
        button.hidden = true;
        try {
            await pwa.install();
        } catch (error) {
            console.warn('Community PWA install:', error);
        }
    };
}
