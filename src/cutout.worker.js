import { cutoutMask } from './cutout.js';

self.onmessage = ({ data }) => {
  try {
    const mask = cutoutMask(data.image, data.strokes, data.options);
    self.postMessage({ mask }, [mask.buffer]);
  } catch (error) {
    self.postMessage({ error: error.message });
  }
};
