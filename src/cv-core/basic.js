/**
 * basic.js
 * VisLab CV_CORE 基础图像处理模块（阶段 6A-1A-2B）。
 *
 * 冻结接口：toGrayscale、filter、threshold、morphology、fillHoles
 */
(function () {
  'use strict';

  window.CV_CORE = window.CV_CORE || {};
  window.CV_CORE.basic = window.CV_CORE.basic || {};

  const ERR = (window.CV_CORE.errors && window.CV_CORE.errors.codes) || {};
  const types = window.CV_CORE.types || {};

  function createError(code, message, functionName, details) {
    if (window.CV_CORE.errors && typeof window.CV_CORE.errors.createError === 'function') {
      return window.CV_CORE.errors.createError(code, message, functionName, details);
    }
    return new Error(message);
  }

  function notImplemented(functionName) {
    throw createError(
      ERR.ERR_NOT_IMPLEMENTED || 'ERR_NOT_IMPLEMENTED',
      functionName + ' 在阶段 6A-1A-2B 尚未实现。',
      functionName
    );
  }

  /**
   * 将值限制在 [min, max] 区间。
   */
  function _clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  /**
   * 使用 clamp-to-edge 规则读取像素。
   */
  function _getPixelClamped(data, width, height, x, y) {
    const cx = Math.min(width - 1, Math.max(0, x));
    const cy = Math.min(height - 1, Math.max(0, y));
    return data[cy * width + cx];
  }

  /**
   * 验证 kernelSize 是否合法。
   */
  function _validateKernelSize(kernelSize, functionName) {
    if (
      typeof kernelSize !== 'number' ||
      !Number.isFinite(kernelSize) ||
      kernelSize !== Math.floor(kernelSize) ||
      kernelSize <= 0 ||
      kernelSize % 2 === 0
    ) {
      throw createError(
        ERR.ERR_INVALID_KERNEL || 'ERR_INVALID_KERNEL',
        'Invalid kernelSize: expected a positive odd integer, got ' + kernelSize + '.',
        functionName
      );
    }
  }

  /**
   * 验证 sigma 是否为正有限数字。
   */
  function _validatePositiveSigma(sigma, functionName) {
    if (typeof sigma !== 'number' || !Number.isFinite(sigma) || sigma <= 0) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid sigma: expected a positive finite number, got ' + sigma + '.',
        functionName
      );
    }
  }

  /**
   * 复制 ROI 对象，避免共享引用。
   */
  function _copyRoi(roi) {
    if (roi === undefined || roi === null) return undefined;
    return {
      x: roi.x,
      y: roi.y,
      width: roi.width,
      height: roi.height
    };
  }

  /**
   * median 中值滤波。
   */
  function _medianFilter(src, kernelSize) {
    const width = src.width;
    const height = src.height;
    const radius = Math.floor(kernelSize / 2);
    const srcData = src.data;
    const dstData = new Float32Array(width * height);
    const windowValues = new Float64Array(kernelSize * kernelSize);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let idx = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            windowValues[idx++] = _getPixelClamped(srcData, width, height, x + dx, y + dy);
          }
        }
        const sorted = Array.prototype.slice.call(windowValues, 0, idx);
        sorted.sort(function (a, b) { return a - b; });
        dstData[y * width + x] = sorted[Math.floor(idx / 2)];
      }
    }

    const result = {
      width: width,
      height: height,
      type: 'gray',
      data: dstData
    };

    const copiedRoi = _copyRoi(src.roi);
    if (copiedRoi !== undefined) {
      result.roi = copiedRoi;
    }

    return result;
  }

  /**
   * gaussian 高斯滤波。
   */
  function _gaussianFilter(src, kernelSize, sigma) {
    const width = src.width;
    const height = src.height;
    const radius = Math.floor(kernelSize / 2);
    const srcData = src.data;
    const dstData = new Float32Array(width * height);

    const kernel = new Float64Array(kernelSize * kernelSize);
    let kernelSum = 0;
    const denom = 2 * sigma * sigma;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const w = Math.exp(-(dx * dx + dy * dy) / denom);
        kernel[(dy + radius) * kernelSize + (dx + radius)] = w;
        kernelSum += w;
      }
    }
    for (let i = 0; i < kernel.length; i++) {
      kernel[i] /= kernelSum;
    }

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let acc = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            const val = _getPixelClamped(srcData, width, height, x + dx, y + dy);
            const w = kernel[(dy + radius) * kernelSize + (dx + radius)];
            acc += val * w;
          }
        }
        dstData[y * width + x] = _clamp(acc, 0, 255);
      }
    }

    const result = {
      width: width,
      height: height,
      type: 'gray',
      data: dstData
    };

    const copiedRoi = _copyRoi(src.roi);
    if (copiedRoi !== undefined) {
      result.roi = copiedRoi;
    }

    return result;
  }

  /**
   * bilateral 双边滤波。
   */
  function _bilateralFilter(src, kernelSize, sigmaRange) {
    const width = src.width;
    const height = src.height;
    const radius = Math.floor(kernelSize / 2);
    const sigmaSpatial = kernelSize / 3;
    const spatialDenom = 2 * sigmaSpatial * sigmaSpatial;
    const rangeDenom = 2 * sigmaRange * sigmaRange;
    const srcData = src.data;
    const dstData = new Float32Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const centerIdx = y * width + x;
        const center = srcData[centerIdx];
        let weightSum = 0;
        let valueSum = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            const neighbor = _getPixelClamped(srcData, width, height, x + dx, y + dy);
            const spatialWeight = Math.exp(-(dx * dx + dy * dy) / spatialDenom);
            const diff = neighbor - center;
            const rangeWeight = Math.exp(-(diff * diff) / rangeDenom);
            const combined = spatialWeight * rangeWeight;
            weightSum += combined;
            valueSum += combined * neighbor;
          }
        }
        dstData[centerIdx] = _clamp(valueSum / weightSum, 0, 255);
      }
    }

    const result = {
      width: width,
      height: height,
      type: 'gray',
      data: dstData
    };

    const copiedRoi = _copyRoi(src.roi);
    if (copiedRoi !== undefined) {
      result.roi = copiedRoi;
    }

    return result;
  }

  /**
   * 自适应均值阈值。
   */
  function _adaptiveThreshold(src, opts) {
    const fnName = 'CV_CORE.basic.threshold';
    const width = src.width;
    const height = src.height;
    const pixels = width * height;

    let blockSize = opts.blockSize;
    if (blockSize === undefined) {
      blockSize = 11;
    }
    if (
      typeof blockSize !== 'number' ||
      !Number.isFinite(blockSize) ||
      blockSize !== Math.floor(blockSize) ||
      blockSize % 2 === 0 ||
      blockSize < 3
    ) {
      throw createError(
        ERR.ERR_INVALID_KERNEL || 'ERR_INVALID_KERNEL',
        'Invalid blockSize: expected an odd integer >= 3, got ' + blockSize + '.',
        fnName
      );
    }

    let C = opts.C;
    if (C === undefined) {
      C = 2;
    }
    if (typeof C !== 'number' || !Number.isFinite(C)) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid C: expected a finite number, got ' + C + '.',
        fnName
      );
    }

    let polarity = opts.polarity;
    if (polarity === undefined) {
      polarity = 'light-on-dark';
    }
    if (polarity !== 'light-on-dark' && polarity !== 'dark-on-light') {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid polarity: expected "light-on-dark" or "dark-on-light", got "' + polarity + '".',
        fnName
      );
    }

    const radius = Math.floor(blockSize / 2);
    const srcData = src.data;
    const maskData = new Uint8Array(pixels);
    let thresholdSum = 0;
    let foregroundCount = 0;
    const isLightOnDark = polarity === 'light-on-dark';

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let count = 0;
        for (let dy = -radius; dy <= radius; dy++) {
          for (let dx = -radius; dx <= radius; dx++) {
            sum += _getPixelClamped(srcData, width, height, x + dx, y + dy);
            count++;
          }
        }
        const localMean = sum / count;
        const localThreshold = localMean - C;
        thresholdSum += localThreshold;
        const value = srcData[y * width + x];
        const isForeground = isLightOnDark ? value > localThreshold : value <= localThreshold;
        if (isForeground) {
          maskData[y * width + x] = 1;
          foregroundCount++;
        }
      }
    }

    const mask = {
      width: width,
      height: height,
      type: 'binary',
      data: maskData
    };

    const copiedRoi = _copyRoi(src.roi);
    if (copiedRoi !== undefined) {
      mask.roi = copiedRoi;
    }

    return {
      mask: mask,
      threshold: pixels > 0 ? thresholdSum / pixels : 0,
      foregroundRatio: pixels > 0 ? foregroundCount / pixels : 0
    };
  }

  /**
   * 将 RGBA ImageWrapper 转换为灰度图。
   * @param {ImageWrapper} src
   * @returns {ImageWrapper}
   */
  window.CV_CORE.basic.toGrayscale = function (src) {
    const fnName = 'CV_CORE.basic.toGrayscale';
    if (typeof types.assertImageWrapper === 'function') {
      types.assertImageWrapper(src, 'rgba', fnName);
    }

    const width = src.width;
    const height = src.height;
    const pixels = width * height;
    const srcData = src.data;
    const dstData = new Float32Array(pixels);

    for (let i = 0; i < pixels; i++) {
      const idx = i * 4;
      const r = srcData[idx];
      const g = srcData[idx + 1];
      const b = srcData[idx + 2];
      dstData[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }

    const result = {
      width: width,
      height: height,
      type: 'gray',
      data: dstData
    };

    if (src.roi !== undefined && src.roi !== null) {
      result.roi = _copyRoi(src.roi);
    }

    return result;
  };

  /**
   * 对灰度图进行阈值分割。
   * @param {ImageWrapper} src
   * @param {'manual'|'otsu'|'adaptive'} method
   * @param {Object} [opts]
   * @returns {{mask: ImageWrapper, threshold: number, foregroundRatio: number}}
   */
  window.CV_CORE.basic.threshold = function (src, method, opts) {
    const fnName = 'CV_CORE.basic.threshold';
    opts = opts || {};

    if (typeof types.assertImageWrapper === 'function') {
      types.assertImageWrapper(src, 'gray', fnName);
    }

    const validMethods = ['manual', 'otsu', 'adaptive'];
    if (validMethods.indexOf(method) === -1) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid threshold method: expected "manual", "otsu" or "adaptive", got "' + method + '"',
        fnName
      );
    }

    if (method === 'adaptive') {
      return _adaptiveThreshold(src, opts);
    }

    const polarity = opts.polarity === undefined ? 'light-on-dark' : opts.polarity;
    if (polarity !== 'light-on-dark' && polarity !== 'dark-on-light') {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid polarity: expected "light-on-dark" or "dark-on-light", got "' + polarity + '".',
        fnName
      );
    }

    let threshold;
    if (method === 'manual') {
      if (!Object.prototype.hasOwnProperty.call(opts, 'threshold')) {
        throw createError(
          ERR.ERR_MISSING_THRESHOLD || 'ERR_MISSING_THRESHOLD',
          'Manual threshold requires opts.threshold.',
          fnName
        );
      }
      const t = opts.threshold;
      if (typeof t !== 'number' || !Number.isFinite(t) || t < 0 || t > 255) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'Threshold must be a finite number in [0, 255], got ' + t + '.',
          fnName
        );
      }
      threshold = t;
    } else if (method === 'otsu') {
      threshold = _otsuThreshold(src.data);
    }

    const width = src.width;
    const height = src.height;
    const pixels = width * height;
    const maskData = new Uint8Array(pixels);
    const isLightOnDark = polarity === 'light-on-dark';
    let foregroundCount = 0;

    for (let i = 0; i < pixels; i++) {
      const value = src.data[i];
      const isForeground = isLightOnDark ? value > threshold : value <= threshold;
      if (isForeground) {
        maskData[i] = 1;
        foregroundCount++;
      } else {
        maskData[i] = 0;
      }
    }

    const mask = {
      width: width,
      height: height,
      type: 'binary',
      data: maskData
    };

    if (src.roi !== undefined && src.roi !== null) {
      mask.roi = _copyRoi(src.roi);
    }

    return {
      mask: mask,
      threshold: threshold,
      foregroundRatio: pixels > 0 ? foregroundCount / pixels : 0
    };
  };

  /**
   * Otsu 阈值计算。
   * @param {Float32Array} data
   * @returns {number} 0~255 整数阈值
   */
  function _otsuThreshold(data) {
    const HIST_SIZE = 256;
    const hist = new Float64Array(HIST_SIZE);
    const totalPixels = data.length;

    for (let i = 0; i < totalPixels; i++) {
      let value = Math.round(data[i]);
      if (value < 0) value = 0;
      else if (value > 255) value = 255;
      hist[value]++;
    }

    let sumTotal = 0;
    for (let i = 0; i < HIST_SIZE; i++) {
      sumTotal += i * hist[i];
    }

    let sumBackground = 0;
    let weightBackground = 0;
    let maxVariance = -1;
    let threshold = 0;

    for (let t = 0; t < HIST_SIZE; t++) {
      weightBackground += hist[t];
      if (weightBackground === 0) continue;

      const weightForeground = totalPixels - weightBackground;
      if (weightForeground === 0) break;

      sumBackground += t * hist[t];

      const meanBackground = sumBackground / weightBackground;
      const meanForeground = (sumTotal - sumBackground) / weightForeground;

      const betweenVariance = weightBackground * weightForeground *
        (meanBackground - meanForeground) * (meanBackground - meanForeground);

      if (betweenVariance > maxVariance) {
        maxVariance = betweenVariance;
        threshold = t;
      }
    }

    return threshold;
  }

  /**
   * 对灰度图进行滤波。
   * @param {ImageWrapper} src
   * @param {'median'|'gaussian'|'bilateral'} kind
   * @param {number} kernelSize
   * @param {number} [sigma]
   * @returns {ImageWrapper}
   */
  window.CV_CORE.basic.filter = function (src, kind, kernelSize, sigma) {
    const fnName = 'CV_CORE.basic.filter';

    if (typeof types.assertImageWrapper === 'function') {
      types.assertImageWrapper(src, 'gray', fnName);
    }

    if (kind !== 'median' && kind !== 'gaussian' && kind !== 'bilateral') {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid filter kind: expected "median", "gaussian" or "bilateral", got "' + kind + '"',
        fnName
      );
    }

    _validateKernelSize(kernelSize, fnName);

    if (kind === 'median') {
      return _medianFilter(src, kernelSize);
    }

    if (kind === 'gaussian') {
      const actualSigma = sigma === undefined ? kernelSize / 6 : sigma;
      _validatePositiveSigma(actualSigma, fnName);
      return _gaussianFilter(src, kernelSize, actualSigma);
    }

    const actualSigmaRange = sigma === undefined ? 25 : sigma;
    _validatePositiveSigma(actualSigmaRange, fnName);
    return _bilateralFilter(src, kernelSize, actualSigmaRange);
  };

  /**
   * 预生成二值形态学结构元素偏移数组。
   * connectivity=4 使用曼哈顿距离菱形（abs(dx)+abs(dy) <= radius）。
   * connectivity=8 使用切比雪夫距离方形（max(abs(dx),abs(dy)) <= radius）。
   * 图像范围外像素恒为背景 0。
   */
  function _buildMorphologyOffsets(radius, connectivity) {
    const offsets = [];
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (connectivity === 4) {
          if (Math.abs(dx) + Math.abs(dy) <= radius) {
            offsets.push({ dx: dx, dy: dy });
          }
        } else {
          if (Math.max(Math.abs(dx), Math.abs(dy)) <= radius) {
            offsets.push({ dx: dx, dy: dy });
          }
        }
      }
    }
    return offsets;
  }

  /**
   * 二值腐蚀。
   * 结构元素覆盖的所有位置均在图像范围内且值为 1，输出才为 1；
   * 任意位置越界或为 0，输出为 0。
   */
  function _erodeBinary(src, offsets) {
    const width = src.width;
    const height = src.height;
    const srcData = src.data;
    const dstData = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let value = 1;
        for (let i = 0; i < offsets.length; i++) {
          const nx = x + offsets[i].dx;
          const ny = y + offsets[i].dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
            value = 0;
            break;
          }
          if (srcData[ny * width + nx] === 0) {
            value = 0;
            break;
          }
        }
        dstData[y * width + x] = value;
      }
    }

    return dstData;
  }

  /**
   * 二值膨胀。
   * 结构元素覆盖范围内任意在图像范围内的位置为 1，输出即为 1；
   * 全部位置均为 0 或越界，输出为 0。
   */
  function _dilateBinary(src, offsets) {
    const width = src.width;
    const height = src.height;
    const srcData = src.data;
    const dstData = new Uint8Array(width * height);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let value = 0;
        for (let i = 0; i < offsets.length; i++) {
          const nx = x + offsets[i].dx;
          const ny = y + offsets[i].dy;
          if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
            if (srcData[ny * width + nx] === 1) {
              value = 1;
              break;
            }
          }
        }
        dstData[y * width + x] = value;
      }
    }

    return dstData;
  }

  /**
   * 二值形态学操作。
   * @param {ImageWrapper} src
   * @param {'erode'|'dilate'|'open'|'close'} op
   * @param {number} radius
   * @param {4|8} [connectivity]
   * @returns {ImageWrapper}
   */
  window.CV_CORE.basic.morphology = function (src, op, radius, connectivity) {
    const fnName = 'CV_CORE.basic.morphology';

    types.assertImageWrapper(src, 'binary', fnName);

    const validOps = ['erode', 'dilate', 'open', 'close'];
    if (validOps.indexOf(op) === -1) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid morphology op: expected "erode", "dilate", "open" or "close", got "' + op + '"',
        fnName
      );
    }

    if (
      typeof radius !== 'number' ||
      !Number.isFinite(radius) ||
      radius !== Math.floor(radius) ||
      radius < 1
    ) {
      throw createError(
        ERR.ERR_INVALID_RADIUS || 'ERR_INVALID_RADIUS',
        'Invalid radius: expected a positive integer, got ' + radius + '.',
        fnName
      );
    }

    if (connectivity !== undefined && connectivity !== 4 && connectivity !== 8) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid connectivity: expected 4 or 8, got ' + connectivity + '.',
        fnName
      );
    }

    const conn = connectivity === undefined ? 8 : connectivity;
    const offsets = _buildMorphologyOffsets(radius, conn);

    let dstData;
    if (op === 'erode') {
      dstData = _erodeBinary(src, offsets);
    } else if (op === 'dilate') {
      dstData = _dilateBinary(src, offsets);
    } else if (op === 'open') {
      const erodedData = _erodeBinary(src, offsets);
      const erodedWrapper = {
        width: src.width,
        height: src.height,
        type: 'binary',
        data: erodedData
      };
      dstData = _dilateBinary(erodedWrapper, offsets);
    } else {
      // close
      const dilatedData = _dilateBinary(src, offsets);
      const dilatedWrapper = {
        width: src.width,
        height: src.height,
        type: 'binary',
        data: dilatedData
      };
      dstData = _erodeBinary(dilatedWrapper, offsets);
    }

    const result = {
      width: src.width,
      height: src.height,
      type: 'binary',
      data: dstData
    };

    const copiedRoi = _copyRoi(src.roi);
    if (copiedRoi !== undefined) {
      result.roi = copiedRoi;
    }

    return result;
  };

  /**
   * 标记与图像边界通过 4 邻域连通的背景像素。
   * 使用 head/tail 索引队列，时间复杂度 O(N)。
   */
  function _markExteriorBackground(src) {
    const width = src.width;
    const height = src.height;
    const pixels = width * height;
    const srcData = src.data;
    const exterior = new Uint8Array(pixels);
    const queue = new Int32Array(pixels);
    let head = 0;
    let tail = 0;

    function enqueue(x, y) {
      const idx = y * width + x;
      if (exterior[idx] === 0 && srcData[idx] === 0) {
        exterior[idx] = 1;
        queue[tail++] = idx;
      }
    }

    // 扫描四条边界，将所有边界背景像素加入队列。
    for (let x = 0; x < width; x++) {
      enqueue(x, 0);
      enqueue(x, height - 1);
    }
    for (let y = 1; y < height - 1; y++) {
      enqueue(0, y);
      enqueue(width - 1, y);
    }

    // 4 邻域泛洪。
    while (head < tail) {
      const idx = queue[head++];
      const x = idx % width;
      const y = Math.floor(idx / width);

      if (x > 0) enqueue(x - 1, y);
      if (x < width - 1) enqueue(x + 1, y);
      if (y > 0) enqueue(x, y - 1);
      if (y < height - 1) enqueue(x, y + 1);
    }

    return exterior;
  }

  /**
   * 二值图孔洞填充。
   * 前景保持为 1；与边界 4 连通的外部背景保持为 0；
   * 其余背景（孔洞）填充为 1。
   */
  function _fillHolesBinary(src) {
    const width = src.width;
    const height = src.height;
    const pixels = width * height;
    const srcData = src.data;
    const exterior = _markExteriorBackground(src);
    const dstData = new Uint8Array(pixels);

    for (let i = 0; i < pixels; i++) {
      if (srcData[i] === 1) {
        dstData[i] = 1;
      } else {
        dstData[i] = exterior[i] === 1 ? 0 : 1;
      }
    }

    return dstData;
  }

  /**
   * 填充二值图中的孔洞。
   * @param {ImageWrapper} src
   * @param {Object} [opts]
   * @param {'fill'} [opts.mode]
   * @returns {ImageWrapper}
   */
  window.CV_CORE.basic.fillHoles = function (src, opts) {
    const fnName = 'CV_CORE.basic.fillHoles';

    types.assertImageWrapper(src, 'binary', fnName);

    let options;
    if (opts === undefined) {
      options = {};
    } else {
      if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'Invalid opts: expected an object, got ' + opts + '.',
          fnName
        );
      }
      options = opts;
    }

    const mode = options.mode === undefined ? 'fill' : options.mode;
    if (mode !== 'fill') {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid mode: expected "fill", got "' + mode + '".',
        fnName
      );
    }

    const dstData = _fillHolesBinary(src);

    const result = {
      width: src.width,
      height: src.height,
      type: 'binary',
      data: dstData
    };

    const copiedRoi = _copyRoi(src.roi);
    if (copiedRoi !== undefined) {
      result.roi = copiedRoi;
    }

    return result;
  };
})();
