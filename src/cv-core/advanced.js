/**
 * advanced.js
 * VisLab CV_CORE 高级视觉算法模块（阶段 6A-1A-1 实现）。
 *
 * 冻结接口：distanceTransform、watershed、skeletonize、pruneSkeleton、measureSkeleton
 *
 * 实现说明：
 * - distanceTransform：两遍扫描近似欧氏距离变换 + 4-邻域 Manhattan 距离变换。
 *   输出每个前景像素到最近背景像素的距离；背景像素输出 0。
 * - watershed：基于标记的迭代式泛洪分水岭。使用按（距离、标签）排序的优先队列，
 *   标签冲突边界保持为 0。支持空标记检测 ERR_EMPTY_MARKERS。
 * - skeletonize：Zhang-Suen 并行细化算法，保持拓扑、保护闭环、单像素宽。
 * - pruneSkeleton：识别端点并沿骨架追踪，删除长度 <= maxSpurLength 的短毛刺。
 * - measureSkeleton：8-邻域建图，区分端点/交叉点，追踪骨架段，计算总长度、
 *   分支数、端点数、交叉点数及段列表。
 */
(function () {
  'use strict';

  window.CV_CORE = window.CV_CORE || {};
  window.CV_CORE.advanced = window.CV_CORE.advanced || {};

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

  function _copyRoi(roi) {
    if (roi === undefined || roi === null) return undefined;
    return {
      x: roi.x,
      y: roi.y,
      width: roi.width,
      height: roi.height
    };
  }

  function _isPositiveInteger(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && Math.floor(value) === value;
  }

  function _isNonNegativeInteger(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0 && Math.floor(value) === value;
  }

  // ==================== distanceTransform ====================

  /**
   * 8-邻域近似欧氏距离变换。
   * 前景像素值 = 到最近背景像素的距离；背景像素值 = 0。
   *
   * @param {ImageWrapper} binaryImage
   * @param {'euclidean'|'manhattan'} [metric='euclidean']
   * @returns {ImageWrapper}
   */
  window.CV_CORE.advanced.distanceTransform = function (binaryImage, metric) {
    const fnName = 'CV_CORE.advanced.distanceTransform';
    types.assertImageWrapper(binaryImage, 'binary', fnName);

    if (metric === undefined) {
      metric = 'euclidean';
    }
    if (metric !== 'euclidean' && metric !== 'manhattan') {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid metric: expected "euclidean" or "manhattan", got ' + metric + '.',
        fnName
      );
    }

    const width = binaryImage.width;
    const height = binaryImage.height;
    const pixels = width * height;
    const srcData = binaryImage.data;
    const outData = new Float32Array(pixels);

    // 距离语义：前景像素 = 到最近背景像素的距离；背景像素 = 0。
    // 若图像中存在实际背景像素（0），则以这些背景像素为种子进行距离传播；
    // 若图像全为前景（全 1），则将图像边界视为背景，边界像素距离为 0。
    // 孤立单像素前景对象的距离为 0（对象无内部可言）。
    let hasBackground = false;
    for (let i = 0; i < pixels; i++) {
      if (srcData[i] !== 1) {
        hasBackground = true;
        break;
      }
    }

    function _isIsolatedForeground(idx) {
      const x = idx % width;
      const y = Math.floor(idx / width);
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          if (srcData[ny * width + nx] === 1) return false;
        }
      }
      return true;
    }

    for (let i = 0; i < pixels; i++) {
      if (srcData[i] !== 1) {
        outData[i] = 0;
      } else if (_isIsolatedForeground(i)) {
        outData[i] = 0;
      } else if (!hasBackground) {
        const x = i % width;
        const y = Math.floor(i / width);
        outData[i] = (x === 0 || x === width - 1 || y === 0 || y === height - 1) ? 0 : Infinity;
      } else {
        outData[i] = Infinity;
      }
    }

    if (metric === 'manhattan') {
      // 4-邻域两遍扫描。
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = y * width + x;
          if (outData[idx] === 0) continue;
          if (x > 0) outData[idx] = Math.min(outData[idx], outData[idx - 1] + 1);
          if (y > 0) outData[idx] = Math.min(outData[idx], outData[idx - width] + 1);
        }
      }
      for (let y = height - 1; y >= 0; y--) {
        for (let x = width - 1; x >= 0; x--) {
          const idx = y * width + x;
          if (outData[idx] === 0) continue;
          if (x < width - 1) outData[idx] = Math.min(outData[idx], outData[idx + 1] + 1);
          if (y < height - 1) outData[idx] = Math.min(outData[idx], outData[idx + width] + 1);
        }
      }
    } else {
      // 8-邻域近似欧氏距离变换。
      const SQRT2 = Math.SQRT2 || Math.sqrt(2);
      // 正向扫描：左上、上、右上、左。
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = y * width + x;
          if (outData[idx] === 0) continue;
          let best = outData[idx];
          if (x > 0 && y > 0) best = Math.min(best, outData[idx - width - 1] + SQRT2);
          if (y > 0) best = Math.min(best, outData[idx - width] + 1);
          if (x < width - 1 && y > 0) best = Math.min(best, outData[idx - width + 1] + SQRT2);
          if (x > 0) best = Math.min(best, outData[idx - 1] + 1);
          outData[idx] = best;
        }
      }
      // 反向扫描：右、左下、下、右下。
      for (let y = height - 1; y >= 0; y--) {
        for (let x = width - 1; x >= 0; x--) {
          const idx = y * width + x;
          if (outData[idx] === 0) continue;
          let best = outData[idx];
          if (x < width - 1) best = Math.min(best, outData[idx + 1] + 1);
          if (x > 0 && y < height - 1) best = Math.min(best, outData[idx + width - 1] + SQRT2);
          if (y < height - 1) best = Math.min(best, outData[idx + width] + 1);
          if (x < width - 1 && y < height - 1) best = Math.min(best, outData[idx + width + 1] + SQRT2);
          outData[idx] = best;
        }
      }
    }

    const result = {
      width: width,
      height: height,
      type: 'float',
      data: outData
    };
    const copiedRoi = _copyRoi(binaryImage.roi);
    if (copiedRoi !== undefined) {
      result.roi = copiedRoi;
    }
    return result;
  };

  // ==================== watershed ====================

  /**
   * 基于标记的分水岭分割。
   *
   * 算法：从标记出发，按距离递增进行确定性泛洪。像素首次被某标记到达即归该标记；
   * 若已被标记且新到达的标记不同，则将该像素置为冲突边界（0）。
   *
   * 返回结构：
   *   {
   *     labels: ImageWrapper(type='label'),
   *     components: Component[],
   *     mask: ImageWrapper(type='binary')
   *   }
   *
   * @param {ImageWrapper} mask 二值掩码
   * @param {ImageWrapper} markers 标记图（label）
   * @returns {{labels: ImageWrapper, components: Component[], mask: ImageWrapper}}
   */
  window.CV_CORE.advanced.watershed = function (mask, markers) {
    const fnName = 'CV_CORE.advanced.watershed';
    types.assertImageWrapper(mask, 'binary', fnName);
    types.assertImageWrapper(markers, 'label', fnName);

    if (mask.width !== markers.width || mask.height !== markers.height) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'mask and markers must have the same dimensions.',
        fnName
      );
    }

    const width = mask.width;
    const height = mask.height;
    const pixels = width * height;
    const maskData = mask.data;
    const markerData = markers.data;

    // 检查 markers 是否为空
    let markerCount = 0;
    for (let i = 0; i < pixels; i++) {
      if (markerData[i] !== 0) markerCount++;
    }
    if (markerCount === 0) {
      throw createError(
        ERR.ERR_EMPTY_MARKERS || 'ERR_EMPTY_MARKERS',
        'markers image contains no non-zero labels.',
        fnName
      );
    }

    const labelsData = new Int32Array(pixels);
    const distData = new Int32Array(pixels);
    const finalized = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i++) {
      labelsData[i] = 0;
      distData[i] = -1;
      finalized[i] = 0;
    }

    // 优先队列元素：{dist, label, x, y}
    // 按 dist 升序、label 升序排列，保证确定性。
    const queue = [];

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (maskData[idx] !== 1) continue;
        const lbl = markerData[idx];
        if (lbl !== 0) {
          labelsData[idx] = lbl;
          distData[idx] = 0;
          queue.push({ dist: 0, label: lbl, x: x, y: y });
        }
      }
    }

    // 简单按插入顺序排序（所有初始距离为 0，按 label 稳定）。
    queue.sort(function (a, b) {
      if (a.dist !== b.dist) return a.dist - b.dist;
      return a.label - b.label;
    });

    const neighbors4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let head = 0;

    function enqueue(item) {
      // 按 dist/label 插入到合适位置
      let lo = head;
      let hi = queue.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const m = queue[mid];
        if (m.dist < item.dist || (m.dist === item.dist && m.label < item.label)) {
          lo = mid + 1;
        } else {
          hi = mid;
        }
      }
      queue.splice(lo, 0, item);
    }

    while (head < queue.length) {
      const item = queue[head++];
      const cx = item.x;
      const cy = item.y;
      const cLabel = item.label;
      const cDist = item.dist;
      const cIdx = cy * width + cx;

      // 已最终化的像素不再扩展，避免边界冲突导致同一像素被反复入队。
      if (finalized[cIdx]) continue;
      finalized[cIdx] = 1;

      // 当前像素若是边界（标签被冲突置 0），不参与后续泛洪。
      if (labelsData[cIdx] === 0) continue;

      for (let n = 0; n < neighbors4.length; n++) {
        const nx = cx + neighbors4[n][0];
        const ny = cy + neighbors4[n][1];
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        const nIdx = ny * width + nx;
        if (maskData[nIdx] !== 1) continue;
        if (finalized[nIdx]) continue;

        if (labelsData[nIdx] === 0) {
          labelsData[nIdx] = cLabel;
          distData[nIdx] = cDist + 1;
          enqueue({ dist: cDist + 1, label: cLabel, x: nx, y: ny });
        } else if (labelsData[nIdx] !== cLabel) {
          // 冲突边界置 0，并标记为最终化，防止反复重标。
          labelsData[nIdx] = 0;
          distData[nIdx] = -1;
          finalized[nIdx] = 1;
        }
      }
    }

    // 计算 components
    const components = [];
    const stats = {};
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        const lbl = labelsData[idx];
        if (lbl <= 0) continue;
        if (!stats[lbl]) {
          stats[lbl] = {
            label: lbl,
            area: 0,
            sumX: 0,
            sumY: 0,
            minX: width,
            minY: height,
            maxX: -1,
            maxY: -1
          };
        }
        const s = stats[lbl];
        s.area++;
        s.sumX += x;
        s.sumY += y;
        if (x < s.minX) s.minX = x;
        if (y < s.minY) s.minY = y;
        if (x > s.maxX) s.maxX = x;
        if (y > s.maxY) s.maxY = y;
      }
    }

    for (const key in stats) {
      if (!Object.prototype.hasOwnProperty.call(stats, key)) continue;
      const s = stats[key];
      components.push({
        label: s.label,
        area: s.area,
        centroidX: s.sumX / s.area,
        centroidY: s.sumY / s.area,
        boundingBox: {
          x: s.minX,
          y: s.minY,
          width: s.maxX - s.minX + 1,
          height: s.maxY - s.minY + 1
        }
      });
    }

    // 按 label 排序，保持确定性
    components.sort(function (a, b) { return a.label - b.label; });

    const outMaskData = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i++) {
      outMaskData[i] = labelsData[i] > 0 ? 1 : 0;
    }

    const labels = {
      width: width,
      height: height,
      type: 'label',
      data: labelsData
    };
    const outMask = {
      width: width,
      height: height,
      type: 'binary',
      data: outMaskData
    };
    const copiedRoi = _copyRoi(mask.roi);
    if (copiedRoi !== undefined) {
      labels.roi = copiedRoi;
      outMask.roi = _copyRoi(copiedRoi);
    }

    return {
      labels: labels,
      components: components,
      mask: outMask
    };
  };

  // ==================== skeletonize ====================

  /**
   * 计算二值图中某像素的 8-邻域前景像素数。
   */
  function _neighbourCount(data, width, height, x, y) {
    let count = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        if (data[ny * width + nx] === 1) count++;
      }
    }
    return count;
  }

  /**
   * 计算从某个邻居开始顺时针访问 0->1 转换次数（用于 Zhang-Suen）。
   */
  function _transitions(data, width, height, x, y) {
    const order = [
      [-1, -1], [0, -1], [1, -1], [1, 0],
      [1, 1], [0, 1], [-1, 1], [-1, 0]
    ];
    let count = 0;
    let prev = 0;
    for (let i = 0; i < order.length; i++) {
      const nx = x + order[i][0];
      const ny = y + order[i][1];
      let val = 0;
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        val = data[ny * width + nx] === 1 ? 1 : 0;
      }
      if (i === 0) {
        prev = val;
      } else {
        if (prev === 0 && val === 1) count++;
        prev = val;
      }
    }
    // 首尾闭合
    let first = 0;
    {
      const nx = x + order[0][0];
      const ny = y + order[0][1];
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        first = data[ny * width + nx] === 1 ? 1 : 0;
      }
    }
    if (prev === 0 && first === 1) count++;
    return count;
  }

  /**
   * Zhang-Suen 并行细化骨架化。
   *
   * @param {ImageWrapper} binaryImage
   * @param {number} [iterations] 最大迭代次数；未提供时自动收敛
   * @returns {ImageWrapper}
   */
  window.CV_CORE.advanced.skeletonize = function (binaryImage, iterations) {
    const fnName = 'CV_CORE.advanced.skeletonize';
    types.assertImageWrapper(binaryImage, 'binary', fnName);

    if (iterations !== undefined) {
      if (typeof iterations !== 'number' || !Number.isFinite(iterations) || iterations <= 0 || Math.floor(iterations) !== iterations) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'iterations must be a positive integer when provided.',
          fnName
        );
      }
    }

    const width = binaryImage.width;
    const height = binaryImage.height;
    const pixels = width * height;
    const srcData = binaryImage.data;
    const data = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i++) {
      data[i] = srcData[i];
    }

    const maxIter = iterations !== undefined ? iterations : Math.max(width, height) * 2;
    let changed = true;
    let iter = 0;

    while (changed && iter < maxIter) {
      changed = false;
      iter++;

      // 子迭代 1（含边界；越界邻居按背景 0 处理）
      const toRemove1 = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = y * width + x;
          if (data[idx] !== 1) continue;
          const np = _neighbourCount(data, width, height, x, y);
          if (np < 2 || np > 6) continue;
          if (_transitions(data, width, height, x, y) !== 1) continue;
          const p2 = data[(y - 1) * width + x];
          const p4 = data[y * width + x + 1];
          const p6 = data[(y + 1) * width + x];
          if (p2 === 1 && p4 === 1 && p6 === 1) continue;
          const p4b = p4;
          const p6b = p6;
          const p8 = data[y * width + x - 1];
          if (p4b === 1 && p6b === 1 && p8 === 1) continue;
          toRemove1.push(idx);
        }
      }
      if (toRemove1.length > 0) {
        changed = true;
        for (let i = 0; i < toRemove1.length; i++) {
          data[toRemove1[i]] = 0;
        }
      }

      // 子迭代 2（含边界；越界邻居按背景 0 处理）
      const toRemove2 = [];
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const idx = y * width + x;
          if (data[idx] !== 1) continue;
          const np = _neighbourCount(data, width, height, x, y);
          if (np < 2 || np > 6) continue;
          if (_transitions(data, width, height, x, y) !== 1) continue;
          const p2 = data[(y - 1) * width + x];
          const p4 = data[y * width + x + 1];
          const p8 = data[y * width + x - 1];
          if (p2 === 1 && p4 === 1 && p8 === 1) continue;
          const p6 = data[(y + 1) * width + x];
          if (p2 === 1 && p6 === 1 && p8 === 1) continue;
          toRemove2.push(idx);
        }
      }
      if (toRemove2.length > 0) {
        changed = true;
        for (let i = 0; i < toRemove2.length; i++) {
          data[toRemove2[i]] = 0;
        }
      }
    }

    const result = {
      width: width,
      height: height,
      type: 'binary',
      data: data
    };
    const copiedRoi = _copyRoi(binaryImage.roi);
    if (copiedRoi !== undefined) {
      result.roi = copiedRoi;
    }
    return result;
  };

  // ==================== pruneSkeleton ====================

  /**
   * 获取骨架像素的 8-邻域前景数。
   */
  function _skeletonNeighbourCount(data, width, height, x, y) {
    let count = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
        if (data[ny * width + nx] === 1) count++;
      }
    }
    return count;
  }

  /**
   * 判断是否为端点（8-邻域仅 1 个前景）。
   */
  function _isEndpoint(data, width, height, x, y) {
    return data[y * width + x] === 1 && _skeletonNeighbourCount(data, width, height, x, y) === 1;
  }

  /**
   * 沿骨架从端点追踪一段毛刺，返回路径长度和经过的像素索引列表。
   * 使用迭代方式避免递归栈溢出。
   */
  function _traceSpur(data, width, height, startX, startY, visited) {
    const path = [startY * width + startX];
    let cx = startX;
    let cy = startY;
    visited[startY * width + startX] = 1;

    while (true) {
      let found = false;
      let nextIdx = -1;
      let nextX = -1;
      let nextY = -1;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = cx + dx;
          const ny = cy + dy;
          if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
          const nIdx = ny * width + nx;
          if (data[nIdx] === 1 && !visited[nIdx]) {
            // 选择字典序最小的邻居，保证确定性
            if (nextIdx === -1 || ny < nextY || (ny === nextY && nx < nextX)) {
              nextIdx = nIdx;
              nextX = nx;
              nextY = ny;
            }
            found = true;
          }
        }
      }
      if (!found) break;
      visited[nextIdx] = 1;
      path.push(nextIdx);
      cx = nextX;
      cy = nextY;
      // 到达交叉点（3+ 邻居）或另一个端点时停止追踪
      const nc = _skeletonNeighbourCount(data, width, height, cx, cy);
      if (nc >= 3 || nc === 1) {
        // nc === 1 表示到达另一个端点（孤立线段的另一端）
        // 但这里我们只从端点开始，所以 nc>=3 是交叉点
        break;
      }
    }

    return path;
  }

  /**
   * 骨架毛刺修剪。
   * 迭代删除端点支路，直到剩余支路长度 > maxSpurLength 或只剩主干。
   *
   * @param {ImageWrapper} skeleton
   * @param {number} maxSpurLength 最大允许毛刺长度（像素数）
   * @returns {ImageWrapper}
   */
  window.CV_CORE.advanced.pruneSkeleton = function (skeleton, maxSpurLength) {
    const fnName = 'CV_CORE.advanced.pruneSkeleton';
    types.assertImageWrapper(skeleton, 'binary', fnName);

    if (typeof maxSpurLength !== 'number' || !Number.isFinite(maxSpurLength) || maxSpurLength < 0 || Math.floor(maxSpurLength) !== maxSpurLength) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'maxSpurLength must be a non-negative integer.',
        fnName
      );
    }

    const width = skeleton.width;
    const height = skeleton.height;
    const pixels = width * height;
    const srcData = skeleton.data;
    const data = new Uint8Array(pixels);
    for (let i = 0; i < pixels; i++) {
      data[i] = srcData[i];
    }

    if (maxSpurLength === 0) {
      const result = {
        width: width,
        height: height,
        type: 'binary',
        data: data
      };
      const copiedRoi = _copyRoi(skeleton.roi);
      if (copiedRoi !== undefined) {
        result.roi = copiedRoi;
      }
      return result;
    }

    // 迭代删除短毛刺
    let changed = true;
    let safety = 0;
    while (changed && safety < pixels) {
      changed = false;
      safety++;

      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          if (!_isEndpoint(data, width, height, x, y)) continue;
          const visited = new Uint8Array(pixels);
          const path = _traceSpur(data, width, height, x, y, visited);
          if (path.length <= maxSpurLength) {
            for (let i = 0; i < path.length; i++) {
              data[path[i]] = 0;
            }
            changed = true;
          }
        }
      }
    }

    const result = {
      width: width,
      height: height,
      type: 'binary',
      data: data
    };
    const copiedRoi = _copyRoi(skeleton.roi);
    if (copiedRoi !== undefined) {
      result.roi = copiedRoi;
    }
    return result;
  };

  // ==================== measureSkeleton ====================

  /**
   * 测量骨架几何。
   *
   * 返回结构（严格遵循规格书并兼容扩展）：
   * {
   *   totalLength: number,       // 骨架总长度（px）
   *   branchCount: number,       // 分支/段数
   *   endpoints: number,         // 端点数量
   *   branchPoints: number,      // 交叉点/分支点数量
   *   segments: Segment[],       // 每段信息
   *   measurementMethod: string,
   *   warnings: string[]
   * }
   *
   * Segment: {
   *   length: number,
   *   isClosed: boolean,
   *   endpoints: [{x,y},{x,y}] | []
   * }
   *
   * 长度规则：
   * - 正交相邻像素之间距离 = 1
   * - 对角相邻像素之间距离 = sqrt(2)
   *
   * 实现说明：
   * - 端点为 8-邻域数 = 1 的像素。
   * - 交叉点/分支点为 8-邻域数 >= 3 的像素；相邻（8-连通）的交叉像素被聚合为
   *   一个逻辑分支点，以兼容 Zhang-Suen 在粗线交接处产生的局部 2x2 块。
   * - 在两个逻辑节点（端点或分支点簇）之间追踪单一路径，避免同一条边被重复计算。
   * - 对纯闭环（无节点），从任意未访问像素开始环绕追踪，标记为闭合段。
   *
   * @param {ImageWrapper} skeleton
   * @returns {Object}
   */
  window.CV_CORE.advanced.measureSkeleton = function (skeleton) {
    const fnName = 'CV_CORE.advanced.measureSkeleton';
    types.assertImageWrapper(skeleton, 'binary', fnName);

    const width = skeleton.width;
    const height = skeleton.height;
    const pixels = width * height;
    const data = skeleton.data;

    const warnings = [];

    // 空图
    let hasForeground = false;
    for (let i = 0; i < pixels; i++) {
      if (data[i] === 1) {
        hasForeground = true;
        break;
      }
    }
    if (!hasForeground) {
      return {
        totalLength: 0,
        branchCount: 0,
        endpoints: 0,
        branchPoints: 0,
        segments: [],
        measurementMethod: '8-neighbor graph traversal',
        warnings: ['empty skeleton']
      };
    }

    // 计算每个前景像素的 8-邻域数
    const neighborCount = new Int32Array(pixels);
    const isEndpoint = new Uint8Array(pixels);
    const isJunction = new Uint8Array(pixels);
    let endpointCount = 0;
    let junctionPixelCount = 0;

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (data[idx] !== 1) continue;
        const nc = _skeletonNeighbourCount(data, width, height, x, y);
        neighborCount[idx] = nc;
        if (nc === 1) {
          isEndpoint[idx] = 1;
          endpointCount++;
        } else if (nc >= 3) {
          isJunction[idx] = 1;
          junctionPixelCount++;
        }
      }
    }

    // 统计前景像素数
    let foregroundCount = 0;
    for (let i = 0; i < pixels; i++) {
      if (data[i] === 1) foregroundCount++;
    }

    // 单像素骨架
    if (foregroundCount === 1) {
      return {
        totalLength: 0,
        branchCount: 1,
        endpoints: 0,
        branchPoints: 0,
        segments: [{
          length: 0,
          isClosed: false,
          endpoints: []
        }],
        measurementMethod: '8-neighbor graph traversal',
        warnings: []
      };
    }

    // 对交叉像素进行 8-连通聚类，每个簇视为一个逻辑分支点
    const junctionLabel = new Int32Array(pixels);
    for (let i = 0; i < pixels; i++) junctionLabel[i] = -1;
    let junctionClusterCount = 0;
    const junctionClusterPixels = []; // array of arrays of indices

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (isJunction[idx] !== 1 || junctionLabel[idx] >= 0) continue;

        // BFS/栈聚类（迭代，避免递归）
        const cluster = [idx];
        junctionLabel[idx] = junctionClusterCount;
        let head = 0;
        while (head < cluster.length) {
          const cIdx = cluster[head++];
          const cx = cIdx % width;
          const cy = Math.floor(cIdx / width);
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              const ny = cy + dy;
              if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
              const nIdx = ny * width + nx;
              if (isJunction[nIdx] === 1 && junctionLabel[nIdx] < 0) {
                junctionLabel[nIdx] = junctionClusterCount;
                cluster.push(nIdx);
              }
            }
          }
        }
        junctionClusterPixels.push(cluster);
        junctionClusterCount++;
      }
    }

    function getJunctionCluster(idx) {
      return isJunction[idx] === 1 ? junctionLabel[idx] : -1;
    }

    const visited = new Uint8Array(pixels);
    const segments = [];

    // 记录已经追踪过的无序节点对，避免同一条边重复记录
    const seenNodePairs = new Set();

    function nodeKey(aType, aId, bType, bId) {
      // type: 'E' = endpoint, 'J' = junction cluster; id 为像素索引或簇号
      const ka = 'E' + aId;
      const kb = 'J' + bId;
      // 保证无序
      if (aType === 'E' && bType === 'E') {
        const a = aId < bId ? aId : bId;
        const b = aId < bId ? bId : aId;
        return 'EE:' + a + '-' + b;
      }
      if (aType === 'J' && bType === 'J') {
        const a = aId < bId ? aId : bId;
        const b = aId < bId ? bId : aId;
        return 'JJ:' + a + '-' + b;
      }
      return 'EJ:' + (aType === 'E' ? ka + '-' + kb : kb + '-' + ka);
    }

    function recordSegment(pathPixels, closed) {
      // pathPixels: 路径上的像素索引，包含起点和终点（若 closed 则首尾相同或仅含环绕路径）
      let segLen = 0;
      for (let i = 1; i < pathPixels.length; i++) {
        const x1 = pathPixels[i - 1] % width;
        const y1 = Math.floor(pathPixels[i - 1] / width);
        const x2 = pathPixels[i] % width;
        const y2 = Math.floor(pathPixels[i] / width);
        const dx_ = x2 - x1;
        const dy_ = y2 - y1;
        segLen += (Math.abs(dx_) === 1 && Math.abs(dy_) === 1) ? Math.SQRT2 : 1;
      }

      const ep = [];
      if (!closed && pathPixels.length > 0) {
        const firstIdx = pathPixels[0];
        const lastIdx = pathPixels[pathPixels.length - 1];
        ep.push({ x: firstIdx % width, y: Math.floor(firstIdx / width) });
        ep.push({ x: lastIdx % width, y: Math.floor(lastIdx / width) });
      }

      segments.push({
        length: segLen,
        isClosed: closed,
        endpoints: ep
      });
    }

    // 追踪工具：从 (sx,sy) 出发，上一步为 (prevX,prevY)，沿唯一未访问路径前进，
    // 直到遇到端点、交叉簇，或返回起点形成闭合环。
    // path 包含起始节点（prevX,prevY）以及后续经过的像素，以保证边数正确。
    function traceFrom(sx, sy, prevX, prevY) {
      const path = [prevY * width + prevX];
      let cx = sx;
      let cy = sy;
      let px = prevX;
      let py = prevY;
      let startIdx = sy * width + sx;

      while (true) {
        const cIdx = cy * width + cx;
        path.push(cIdx);

        const jCluster = getJunctionCluster(cIdx);
        const isEP = isEndpoint[cIdx] === 1;

        // 到达节点（端点或交叉簇）。若路径长度>0 且不是起点，记录段。
        if (path.length > 1 && (isEP || jCluster >= 0)) {
          return { endIdx: cIdx, endIsEndpoint: isEP, endCluster: jCluster, path: path };
        }

        // 普通点：选择非前驱的前景邻居（应唯一）
        let found = false;
        let nextX = -1;
        let nextY = -1;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const tx = cx + dx;
            const ty = cy + dy;
            if (tx < 0 || tx >= width || ty < 0 || ty >= height) continue;
            if (tx === px && ty === py) continue;
            const tIdx = ty * width + tx;
            if (data[tIdx] === 1) {
              nextX = tx;
              nextY = ty;
              found = true;
            }
          }
        }
        if (!found) {
          return { endIdx: cIdx, endIsEndpoint: isEP, endCluster: jCluster, path: path, deadEnd: true };
        }
        px = cx;
        py = cy;
        cx = nextX;
        cy = nextY;
      }
    }

    // 从每个端点出发追踪（端点只有 1 个邻居）
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (isEndpoint[idx] !== 1) continue;

        // 找到唯一邻居作为起点
        let nx = -1, ny = -1;
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const tx = x + dx;
            const ty = y + dy;
            if (tx < 0 || tx >= width || ty < 0 || ty >= height) continue;
            if (data[ty * width + tx] === 1) {
              nx = tx; ny = ty;
            }
          }
        }
        if (nx < 0) continue;

        const traced = traceFrom(nx, ny, x, y);
        const startType = 'E';
        const startId = idx;
        let endType, endId;
        if (traced.endIsEndpoint) {
          endType = 'E'; endId = traced.endIdx;
        } else if (traced.endCluster >= 0) {
          endType = 'J'; endId = traced.endCluster;
        } else {
          // 死端，忽略
          continue;
        }
        const key = nodeKey(startType, startId, endType, endId);
        if (seenNodePairs.has(key)) continue;
        seenNodePairs.add(key);

        // 标记路径上的普通像素为已访问（节点像素不标记，允许其他路径使用）
        for (let i = 1; i < traced.path.length - 1; i++) {
          visited[traced.path[i]] = 1;
        }
        recordSegment(traced.path, false);
      }
    }

    // 从每个交叉簇出发，向每个未访问方向追踪
    for (let c = 0; c < junctionClusterCount; c++) {
      const cluster = junctionClusterPixels[c];
      for (let k = 0; k < cluster.length; k++) {
        const cIdx = cluster[k];
        const cx = cIdx % width;
        const cy = Math.floor(cIdx / width);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            if (dx === 0 && dy === 0) continue;
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || nx >= width || ny < 0 || ny >= height) continue;
            const nIdx = ny * width + nx;
            if (data[nIdx] !== 1) continue;
            if (visited[nIdx]) continue;
            if (getJunctionCluster(nIdx) === c) continue; // 同簇内部不追踪

            const traced = traceFrom(nx, ny, cx, cy);
            const startType = 'J';
            const startId = c;
            let endType, endId, closed = false;
            if (traced.endIsEndpoint) {
              endType = 'E'; endId = traced.endIdx;
            } else if (traced.endCluster >= 0) {
              if (traced.endCluster === c) {
                closed = true;
                endType = 'J'; endId = c;
              } else {
                endType = 'J'; endId = traced.endCluster;
              }
            } else {
              continue;
            }
            const key = nodeKey(startType, startId, endType, endId);
             if (!closed && seenNodePairs.has(key)) continue;
             if (!closed) seenNodePairs.add(key);

             for (let i = 1; i < traced.path.length - 1; i++) {
               visited[traced.path[i]] = 1;
             }
             recordSegment(traced.path, closed);
          }
        }
      }
    }

    // 处理剩余未访问的前景像素：纯闭环（无节点）
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const idx = y * width + x;
        if (data[idx] !== 1 || visited[idx] || isEndpoint[idx] === 1 || isJunction[idx] === 1) continue;

        // 沿未访问像素环绕追踪
        const path = [];
        let cx = x;
        let cy = y;
        let prevX = -1;
        let prevY = -1;
        let closed = false;

        while (true) {
          const cIdx = cy * width + cx;
          if (visited[cIdx] || path.indexOf(cIdx) >= 0) {
            if (cIdx === idx) closed = true;
            break;
          }
          visited[cIdx] = 1;
          path.push(cIdx);

          let found = false;
          let nextX = -1;
          let nextY = -1;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const tx = cx + dx;
              const ty = cy + dy;
              if (tx < 0 || tx >= width || ty < 0 || ty >= height) continue;
              if (tx === prevX && ty === prevY) continue;
              const tIdx = ty * width + tx;
              if (data[tIdx] === 1) {
                nextX = tx;
                nextY = ty;
                found = true;
              }
            }
          }
          if (!found) break;
          prevX = cx;
          prevY = cy;
          cx = nextX;
          cy = nextY;
        }

        if (path.length > 0) {
          recordSegment(path, closed);
        }
      }
    }

    // 稳定排序：长度降序，端点字典序
    segments.sort(function (a, b) {
      if (b.length !== a.length) return b.length - a.length;
      const a0 = a.endpoints[0] || { x: -1, y: -1 };
      const b0 = b.endpoints[0] || { x: -1, y: -1 };
      if (a0.y !== b0.y) return a0.y - b0.y;
      return a0.x - b0.x;
    });

    // 去重闭合段（按长度）
    const seenClosed = new Set();
    const uniqueSegments = [];
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      if (s.isClosed) {
        const key = 'closed:' + s.length.toFixed(6);
        if (seenClosed.has(key)) continue;
        seenClosed.add(key);
      }
      uniqueSegments.push(s);
    }

    let totalLength = 0;
    for (let i = 0; i < uniqueSegments.length; i++) {
      totalLength += uniqueSegments[i].length;
    }

    return {
      totalLength: totalLength,
      branchCount: uniqueSegments.length,
      endpoints: endpointCount,
      branchPoints: junctionClusterCount,
      segments: uniqueSegments,
      measurementMethod: '8-neighbor graph traversal',
      warnings: warnings
    };
  };
})();
