import { AudioPlayer } from '../../vendor/audio.js';

const tone = (hz, end, ms, gain, delayMs = 0) => ({
    kind: 'tone',
    type: 'sine',
    hz,
    end,
    ms,
    gain,
    delay: delayMs,
});
export function createVillageSound() {
    return new AudioPlayer({
        volume: 0.3,
        maxVoices: 3,
        sounds: {
            join: {
                category: 'sfx',
                layers: [tone(523, 523, 135, 0.23), tone(659, 659, 180, 0.2, 55)],
            },
            gate: {
                category: 'sfx',
                layers: [
                    tone(330, 392, 240, 0.24),
                    tone(523, 659, 260, 0.18, 72),
                    tone(784, 784, 190, 0.1, 140),
                ],
            },
        },
    });
}
