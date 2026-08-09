/**
 * components.js
 * VisLab CV_CORE 连通分量/组件分析模块（阶段 6A-1A-3A）。
 *
 * 冻结接口：connectedComponents、removeBorderObjects
 */
(function () {
  'use strict';

  window.CV_CORE = window.CV_CORE || {};
  window.CV_CORE.components = window.CV_CORE.components || {};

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
      functionName + ' 在阶段 6A-1A-1 尚未实现。',
      functionName
    );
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
   * 获取 4 连通或 8 连通的邻居偏移。
   * 返回 [{dx, dy}] 数组。
   */
  function _getNeighborOffsets(connectivity) {
    if (connectivity === 4) {
      return [
        { dx: -1, dy: 0 },
        { dx: 1, dy: 0 },
        { dx: 0, dy: -1 },
        { dx: 0, dy: 1 }
      ];
    }
    return [
      { dx: -1, dy: -1 },
      { dx: 0, dy: -1 },
      { dx: 1, dy: -1 },
      { dx: -1, dy: 0 },
      { dx: 1, dy: 0 },
      { dx: -1, dy: 1 },
      { dx: 0, dy: 1 },
      { dx: 1, dy: 1 }
    ];
  }

  /**
   * 二值图连通域标记。
   * 使用固定容量 Int32Array 队列与 head/tail 索引，时间复杂度 O(N)。
   * @param {ImageWrapper} src
   * @param {4|8} connectivity
   * @returns {{labels: ImageWrapper, components: Component[]}}
   */
  function _connectedComponentsBinary(src, connectivity) {
    const width = src.width;
    const height = src.height;
    const pixels = width * height;
    const srcData = src.data;
    const labelsData = new Int32Array(pixels);
    const queue = new Int32Array(pixels);

    const neighbors = _getNeighborOffsets(connectivity);
    const components = [];
    let currentLabel = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (srcData[idx] !== 1 || labelsData[idx] !== 0) {
          continue;
        }

        // 发现新的前景连通域。
        currentLabel++;
        let head = 0;
        let tail = 0;

        labelsData[idx] = currentLabel;
        queue[tail++] = idx;

        let area = 0;
        let sumX = 0;
        let sumY = 0;
        let minX = width;
        let minY = height;
        let maxX = -1;
        let maxY = -1;

        while (head < tail) {
          const currentIdx = queue[head++];
          const cx = currentIdx % width;
          const cy = Math.floor(currentIdx / width);

          area++;
          sumX += cx;
          sumY += cy;
          if (cx < minX) minX = cx;
          if (cy < minY) minY = cy;
          if (cx > maxX) maxX = cx;
          if (cy > maxY) maxY = cy;

          for (let n = 0; n < neighbors.length; n++) {
            const nx = cx + neighbors[n].dx;
            const ny = cy + neighbors[n].dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) {
              continue;
            }
            const nIdx = ny * width + nx;
            if (srcData[nIdx] === 1 && labelsData[nIdx] === 0) {
              labelsData[nIdx] = currentLabel;
              queue[tail++] = nIdx;
            }
          }
        }

        components.push({
          label: currentLabel,
          area: area,
          centroidX: sumX / area,
          centroidY: sumY / area,
          boundingBox: {
            x: minX,
            y: minY,
            width: maxX - minX + 1,
            height: maxY - minY + 1
          }
        });
      }
    }

    const labels = {
      width: width,
      height: height,
      type: 'label',
      data: labelsData
    };

    const copiedRoi = _copyRoi(src.roi);
    if (copiedRoi !== undefined) {
      labels.roi = copiedRoi;
    }

    return {
      labels: labels,
      components: components
    };
  }

  window.CV_CORE.components.connectedComponents = function (src, connectivity) {
    const fnName = 'CV_CORE.components.connectedComponents';

    types.assertImageWrapper(src, 'binary', fnName);

    if (connectivity === undefined) {
      connectivity = 8;
    }
    if (connectivity !== 4 && connectivity !== 8) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid connectivity: expected 4 or 8, got ' + connectivity + '.',
        fnName
      );
    }

    return _connectedComponentsBinary(src, connectivity);
  };

  function _isNonNegativeInteger(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && Number.isInteger(value);
  }

  function _isPositiveInteger(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && Number.isInteger(value);
  }

  /**
   * 验证 ROI 对象。
   * @param {Object} roi
   * @param {number} labelsWidth
   * @param {number} labelsHeight
   * @param {string} fnName
   */
  function _validateRoi(roi, labelsWidth, labelsHeight, fnName) {
    if (roi === null) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'roi cannot be null.',
        fnName
      );
    }
    if (typeof roi !== 'object' || Array.isArray(roi)) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'roi must be a non-array object.',
        fnName
      );
    }
    if (!_isNonNegativeInteger(roi.x)) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'roi.x must be a non-negative integer.',
        fnName
      );
    }
    if (!_isNonNegativeInteger(roi.y)) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'roi.y must be a non-negative integer.',
        fnName
      );
    }
    if (!_isPositiveInteger(roi.width)) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'roi.width must be a positive integer.',
        fnName
      );
    }
    if (!_isPositiveInteger(roi.height)) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'roi.height must be a positive integer.',
        fnName
      );
    }
    if (roi.x + roi.width > labelsWidth) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'roi exceeds labels width.',
        fnName
      );
    }
    if (roi.y + roi.height > labelsHeight) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'roi exceeds labels height.',
        fnName
      );
    }
  }

  /**
   * 验证 components 数组中的每个 component。
   * @param {Component[]} components
   * @param {string} fnName
   */
  function _validateComponents(components, fnName) {
    const seenLabels = new Set();

    for (let i = 0; i < components.length; i++) {
      const c = components[i];

      if (!c || typeof c !== 'object' || Array.isArray(c)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'component must be a non-null object.',
          fnName
        );
      }

      if (!_isPositiveInteger(c.label)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'component label must be a positive integer.',
          fnName
        );
      }

      if (seenLabels.has(c.label)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'component labels must be unique.',
          fnName
        );
      }
      seenLabels.add(c.label);

      if (typeof c.area !== 'number' || !Number.isFinite(c.area) || c.area <= 0) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'component area must be a positive finite number.',
          fnName
        );
      }

      if (typeof c.centroidX !== 'number' || !Number.isFinite(c.centroidX)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'component centroidX must be a finite number.',
          fnName
        );
      }

      if (typeof c.centroidY !== 'number' || !Number.isFinite(c.centroidY)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'component centroidY must be a finite number.',
          fnName
        );
      }

      if (!c.boundingBox || typeof c.boundingBox !== 'object' || Array.isArray(c.boundingBox)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'component boundingBox must be a non-array object.',
          fnName
        );
      }

      if (!_isNonNegativeInteger(c.boundingBox.x)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'boundingBox.x must be a non-negative integer.',
          fnName
        );
      }
      if (!_isNonNegativeInteger(c.boundingBox.y)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'boundingBox.y must be a non-negative integer.',
          fnName
        );
      }
      if (!_isPositiveInteger(c.boundingBox.width)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'boundingBox.width must be a positive integer.',
          fnName
        );
      }
      if (!_isPositiveInteger(c.boundingBox.height)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'boundingBox.height must be a positive integer.',
          fnName
        );
      }
    }
  }

  /**
   * 移除接触图像边界或 ROI 边界的连通域。
   * 时间复杂度 O(N + C)，N 为像素数，C 为组件数。
   *
   * @param {ImageWrapper} labels
   * @param {Component[]} components
   * @param {number} width
   * @param {number} height
   * @param {ROI} [roi]
   * @returns {{mask: ImageWrapper, labels: ImageWrapper, components: Component[], removedLabels: number[]}}
   */
  function _removeBorderObjects(labels, components, width, height, roi) {
    const pixels = width * height;
    const labelsData = labels.data;

    let left = 0;
    let top = 0;
    let right = width - 1;
    let bottom = height - 1;
    if (roi !== undefined) {
      left = roi.x;
      top = roi.y;
      right = roi.x + roi.width - 1;
      bottom = roi.y + roi.height - 1;
    }

    const validLabels = new Set();
    for (let i = 0; i < components.length; i++) {
      validLabels.add(components[i].label);
    }

    const labelsToRemove = new Set();

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const label = labelsData[idx];
        if (label <= 0) {
          continue;
        }

        if (!validLabels.has(label)) {
          labelsToRemove.add(label);
          continue;
        }

        if (x < left || x > right || y < top || y > bottom) {
          labelsToRemove.add(label);
        } else if (x === left || x === right || y === top || y === bottom) {
          labelsToRemove.add(label);
        }
      }
    }

    const outLabelsData = new Int32Array(pixels);
    const maskData = new Uint8Array(pixels);

    for (let i = 0; i < pixels; i++) {
      const label = labelsData[i];
      if (label > 0 && !labelsToRemove.has(label)) {
        outLabelsData[i] = label;
        maskData[i] = 1;
      } else {
        outLabelsData[i] = 0;
        maskData[i] = 0;
      }
    }

    const outLabels = {
      width: width,
      height: height,
      type: 'label',
      data: outLabelsData
    };

    const mask = {
      width: width,
      height: height,
      type: 'binary',
      data: maskData
    };

    if (roi !== undefined) {
      outLabels.roi = _copyRoi(roi);
      mask.roi = _copyRoi(roi);
    }

    const outComponents = [];
    const removedLabels = [];

    for (let i = 0; i < components.length; i++) {
      const c = components[i];
      if (labelsToRemove.has(c.label)) {
        removedLabels.push(c.label);
      } else {
        outComponents.push({
          label: c.label,
          area: c.area,
          centroidX: c.centroidX,
          centroidY: c.centroidY,
          boundingBox: {
            x: c.boundingBox.x,
            y: c.boundingBox.y,
            width: c.boundingBox.width,
            height: c.boundingBox.height
          }
        });
      }
    }

    removedLabels.sort(function (a, b) { return a - b; });

    const uniqueRemovedLabels = [];
    for (let i = 0; i < removedLabels.length; i++) {
      if (i === 0 || removedLabels[i] !== removedLabels[i - 1]) {
        uniqueRemovedLabels.push(removedLabels[i]);
      }
    }

    return {
      mask: mask,
      labels: outLabels,
      components: outComponents,
      removedLabels: uniqueRemovedLabels
    };
  }

  window.CV_CORE.components.removeBorderObjects = function (labels, components, width, height, roi) {
    const fnName = 'CV_CORE.components.removeBorderObjects';

    types.assertImageWrapper(labels, 'label', fnName);

    if (!Array.isArray(components)) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'components must be an Array.',
        fnName
      );
    }

    if (!_isPositiveInteger(width) || width !== labels.width) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'width must be a positive integer equal to labels.width.',
        fnName
      );
    }

    if (!_isPositiveInteger(height) || height !== labels.height) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'height must be a positive integer equal to labels.height.',
        fnName
      );
    }

    if (roi !== undefined) {
      _validateRoi(roi, labels.width, labels.height, fnName);
    }

    _validateComponents(components, fnName);

    return _removeBorderObjects(labels, components, width, height, roi);
  };
})();
