/**
 * contours.js
 * VisLab CV_CORE 轮廓检测与测量模块（阶段 6A-1A-3C-1）。
 *
 * 冻结接口：traceContours、measureContour
 */
(function () {
  'use strict';

  window.CV_CORE = window.CV_CORE || {};
  window.CV_CORE.contours = window.CV_CORE.contours || {};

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
      functionName + ' 在阶段 6A-1A-3C-1 尚未实现。',
      functionName
    );
  }

  function _isPositiveInteger(value) {
    return typeof value === 'number' && Number.isFinite(value) && value > 0 && Math.floor(value) === value;
  }

  /**
   * 计算有向鞋带面积。
   * 点序为屏幕坐标（Y 向下），外轮廓为顺时针，面积为正；
   * 孔洞为逆时针，面积为负。
   *
   * @param {Point[]} points
   * @returns {number}
   */
  function _signedShoelaceArea(points) {
    let sum = 0;
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const p0 = points[i];
      const p1 = points[(i + 1) % n];
      sum += p0.x * p1.y - p0.y * p1.x;
    }
    return sum / 2;
  }

  const _signedShoelace = _signedShoelaceArea;

  /**
   * 计算转弯优先级分数：分数越小优先级越高。
   * 右转（保持前景在右侧）最优先，其次直行，再次左转，最后反向。
   *
   * @param {number} dxIn
   * @param {number} dyIn
   * @param {number} dxOut
   * @param {number} dyOut
   * @returns {number}
   */
  function _turnScore(dxIn, dyIn, dxOut, dyOut) {
    const cross = dxIn * dyOut - dyIn * dxOut;
    const dot = dxIn * dxOut + dyIn * dyOut;
    if (cross < 0) return 0; // 右转
    if (cross === 0 && dot > 0) return 1; // 直行
    if (cross > 0) return 2; // 左转
    return 3; // 反向
  }

  /**
   * 构建目标标签的边界有向边。
   * 每条边使前景始终位于行进方向右侧。
   *
   * 时间复杂度 O(N)，N = width * height。
   *
   * @param {ImageWrapper} labels
   * @param {number} targetLabel
   * @returns {{edges: Array<{startX:number,startY:number,endX:number,endY:number,used:boolean}>, found: boolean}}
   */
  function _buildBoundaryEdges(labels, targetLabel) {
    const width = labels.width;
    const height = labels.height;
    const data = labels.data;
    const edges = [];
    let found = false;

    for (let y = 0; y < height; y++) {
      const row = y * width;
      for (let x = 0; x < width; x++) {
        const idx = row + x;
        if (data[idx] !== targetLabel) {
          continue;
        }
        found = true;

        // 上边暴露：(x, y) -> (x+1, y)
        if (y === 0 || data[idx - width] !== targetLabel) {
          edges.push({ startX: x, startY: y, endX: x + 1, endY: y, used: false });
        }
        // 右边暴露：(x+1, y) -> (x+1, y+1)
        if (x === width - 1 || data[idx + 1] !== targetLabel) {
          edges.push({ startX: x + 1, startY: y, endX: x + 1, endY: y + 1, used: false });
        }
        // 下边暴露：(x+1, y+1) -> (x, y+1)
        if (y === height - 1 || data[idx + width] !== targetLabel) {
          edges.push({ startX: x + 1, startY: y + 1, endX: x, endY: y + 1, used: false });
        }
        // 左边暴露：(x, y+1) -> (x, y)
        if (x === 0 || data[idx - 1] !== targetLabel) {
          edges.push({ startX: x, startY: y + 1, endX: x, endY: y, used: false });
        }
      }
    }

    return { edges: edges, found: found };
  }

  /**
   * 从有向边集合中追踪所有闭合边界线路。
   * 使用 Hierholzer 风格的迭代闭合游走，每条边最多使用一次。
   *
   * 时间复杂度 O(B)，B 为边界边总数。
   *
   * @param {Array<{startX:number,startY:number,endX:number,endY:number,used:boolean}>} edges
   * @returns {Array<Point[]>}
   */
  function _traceBoundaryCircuits(edges) {
    if (edges.length === 0) {
      return [];
    }

    const outgoing = new Map();
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const key = e.startX + ',' + e.startY;
      if (!outgoing.has(key)) {
        outgoing.set(key, []);
      }
      outgoing.get(key).push(i);
    }

    // 按边索引排序，保证确定性
    for (const list of outgoing.values()) {
      list.sort(function (a, b) { return a - b; });
    }

    const circuits = [];

    for (let startIdx = 0; startIdx < edges.length; startIdx++) {
      if (edges[startIdx].used) {
        continue;
      }

      const circuit = [];
      let currentIdx = startIdx;
      let first = true;

      while (true) {
        if (!first && currentIdx === startIdx) {
          break;
        }
        first = false;

        if (edges[currentIdx].used) {
          break;
        }

        const e = edges[currentIdx];
        edges[currentIdx].used = true;
        circuit.push({ x: e.startX, y: e.startY });

        const endKey = e.endX + ',' + e.endY;
        const candidates = outgoing.get(endKey) || [];
        const dxIn = e.endX - e.startX;
        const dyIn = e.endY - e.startY;

        let nextIdx = -1;
        let bestScore = Infinity;

        for (let j = 0; j < candidates.length; j++) {
          const cIdx = candidates[j];
          if (edges[cIdx].used) {
            continue;
          }
          const c = edges[cIdx];
          const dxOut = c.endX - c.startX;
          const dyOut = c.endY - c.startY;
          const score = _turnScore(dxIn, dyIn, dxOut, dyOut);
          if (score < bestScore || (score === bestScore && cIdx < nextIdx)) {
            bestScore = score;
            nextIdx = cIdx;
          }
        }

        if (nextIdx === -1) {
          break;
        }
        currentIdx = nextIdx;
      }

      // 删除连续重复点
      const cleaned = [];
      for (let k = 0; k < circuit.length; k++) {
        const p = circuit[k];
        const prev = cleaned.length > 0 ? cleaned[cleaned.length - 1] : null;
        if (!prev || prev.x !== p.x || prev.y !== p.y) {
          cleaned.push(p);
        }
      }

      if (cleaned.length >= 3) {
        circuits.push(_normalizeCircuit(cleaned));
      }
    }

    return circuits;
  }

  /**
   * 比较两个点序列的字典序（先 y，后 x）。
   *
   * @param {Point[]} a
   * @param {Point[]} b
   * @returns {number}
   */
  function _comparePointSequences(a, b) {
    const n = Math.min(a.length, b.length);
    for (let i = 0; i < n; i++) {
      if (a[i].y !== b[i].y) {
        return a[i].y - b[i].y;
      }
      if (a[i].x !== b[i].x) {
        return a[i].x - b[i].x;
      }
    }
    return a.length - b.length;
  }

  /**
   * 将闭合线路旋转到规范化起点：y 最小，y 相同时 x 最小。
   * 若最小顶点出现多次，选择字典序最小的旋转序列。
   *
   * @param {Point[]} points
   * @returns {Point[]}
   */
  function _normalizeCircuit(points) {
    if (points.length === 0) {
      return points;
    }

    let minY = Infinity;
    let minX = Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.y < minY || (p.y === minY && p.x < minX)) {
        minY = p.y;
        minX = p.x;
      }
    }

    const indices = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.x === minX && p.y === minY) {
        indices.push(i);
      }
    }

    let best = null;
    for (let k = 0; k < indices.length; k++) {
      const start = indices[k];
      const rotated = new Array(points.length);
      for (let i = 0; i < points.length; i++) {
        rotated[i] = points[(start + i) % points.length];
      }
      if (best === null || _comparePointSequences(rotated, best) < 0) {
        best = rotated;
      }
    }

    return best;
  }

  /**
   * 追踪给定标签的轮廓。
   *
   * 像素 (x, y) 表示几何单元 [x, x+1] × [y, y+1]；
   * 输出点为该单元边界的整数网格顶点。
   *
   * 外轮廓在屏幕坐标下为顺时针，有符号鞋带面积为正；
   * 孔洞在屏幕坐标下为逆时针，有符号鞋带面积为负。
   *
   * 时间复杂度 O(N + B)，N = width * height，B 为边界边总数。
   * 空间复杂度 O(N + B)。
   *
   * @param {ImageWrapper} labels
   * @param {number} targetLabel
   * @param {{mode?:'external'|'all', includeHoles?:boolean}} [options]
   * @returns {{outer:Point[], holes:Point[][], targetLabel:number}}
   */
  window.CV_CORE.contours.traceContours = function (labels, targetLabel, options) {
    const fnName = 'CV_CORE.contours.traceContours';

    if (typeof types.assertImageWrapper === 'function') {
      types.assertImageWrapper(labels, 'label', fnName);
    }

    if (!_isPositiveInteger(targetLabel)) {
      throw createError(
        ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
        'Invalid targetLabel: expected a positive integer, got ' + targetLabel + '.',
        fnName
      );
    }

    let mode = 'external';
    let includeHoles = false;

    if (options !== undefined) {
      if (options === null || typeof options !== 'object' || Array.isArray(options)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'Invalid options: expected an object, got ' + options + '.',
          fnName
        );
      }

      if (options.mode !== undefined) {
        if (options.mode !== 'external' && options.mode !== 'all') {
          throw createError(
            ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
            'Invalid mode: expected "external" or "all", got "' + options.mode + '".',
            fnName
          );
        }
        mode = options.mode;
      }

      if (options.includeHoles !== undefined) {
        if (typeof options.includeHoles !== 'boolean') {
          throw createError(
            ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
            'Invalid includeHoles: expected boolean, got ' + options.includeHoles + '.',
            fnName
          );
        }
        includeHoles = options.includeHoles;
      }
    }

    const boundary = _buildBoundaryEdges(labels, targetLabel);

    if (!boundary.found) {
      throw createError(
        ERR.ERR_NO_TARGET || 'ERR_NO_TARGET',
        'targetLabel ' + targetLabel + ' not found in labels.',
        fnName
      );
    }

    const circuits = _traceBoundaryCircuits(boundary.edges);

    const outers = [];
    const holes = [];

    for (let i = 0; i < circuits.length; i++) {
      const circuit = circuits[i];
      const area = _signedShoelaceArea(circuit);

      if (area === 0) {
        throw createError(
          ERR.ERR_INVALID_CONTOURS || 'ERR_INVALID_CONTOURS',
          'Contour with zero signed area detected.',
          fnName
        );
      }

      if (area > 0) {
        outers.push({ points: circuit, area: area });
      } else {
        holes.push({ points: circuit, area: area });
      }
    }

    if (outers.length === 0) {
      throw createError(
        ERR.ERR_INVALID_CONTOURS || 'ERR_INVALID_CONTOURS',
        'No outer contour found for targetLabel ' + targetLabel + '.',
        fnName
      );
    }

    if (outers.length > 1) {
      throw createError(
        ERR.ERR_INVALID_CONTOURS || 'ERR_INVALID_CONTOURS',
        'Multiple disconnected outer contours found for targetLabel ' + targetLabel + '.',
        fnName
      );
    }

    const resultHoles = [];
    if (mode === 'all' && includeHoles) {
      holes.sort(function (a, b) {
        return _comparePointSequences(a.points, b.points);
      });
      for (let i = 0; i < holes.length; i++) {
        const holePoints = holes[i].points;
        const copy = new Array(holePoints.length);
        for (let j = 0; j < holePoints.length; j++) {
          copy[j] = { x: holePoints[j].x, y: holePoints[j].y };
        }
        resultHoles.push(copy);
      }
    }

    const outerPoints = outers[0].points;
    const outerCopy = new Array(outerPoints.length);
    for (let i = 0; i < outerPoints.length; i++) {
      outerCopy[i] = { x: outerPoints[i].x, y: outerPoints[i].y };
    }

    return {
      outer: outerCopy,
      holes: resultHoles,
      targetLabel: targetLabel
    };
  };

  // ============== 阶段 6A-1A-3C-2 measureContour 实现 ==============

  const WARN_PIXEL_CHAIN_GRID = 'pixel-chain：该方法测量栅格单元边界，对曲线通常存在正偏差。';
  const WARN_CROFTON_ORTHO_CORRECTED = 'Crofton：已对低转角正交轮廓使用精确网格边界修正。';
  const WARN_SUBPIXEL_SELF_CONTACT = 'subpixel：自接触轮廓回退到 pixel-chain 估计。';
  const WARN_DEGENERATE = '退化轮廓：outer 点数少于 3，面积与圆度归零。';
  const WARN_OUTER_DIR = 'outer 方向与冻结方向不符（应为顺时针）。';
  const WARN_HOLE_DIR = 'hole 方向与冻结方向不符（应为逆时针）。';
  const WARN_NET_AREA_NONPOSITIVE = '净面积非正：质心回退到外接框中心。';
  const WARN_HOLE_AREA_LARGER = '孔洞总面积大于 outer 面积，面积归零。';
  const WARN_CIRCULARITY_CLAMPED = 'circularity 原始值超过 1，已截断到 [0,1]。';

  const CROFTON_C1 = Math.PI / 4 * (1 + 1 / Math.SQRT2);
  const CROFTON_C2 = Math.PI / (4 * Math.SQRT2);
  const CROFTON_C3 = Math.PI / (2 * Math.SQRT2);
  const CROFTON_C4 = Math.PI / 4;
  const CROFTON_LUT = [
    0, CROFTON_C1, CROFTON_C2, CROFTON_C3,
    0, CROFTON_C1, 0, CROFTON_C2,
    CROFTON_C4, Math.PI / 2, CROFTON_C2, CROFTON_C2,
    CROFTON_C4, Math.PI / 2, 0, 0
  ];

  function _isNonNullObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function _addWarningUnique(warnings, msg) {
    if (warnings.indexOf(msg) === -1) warnings.push(msg);
  }

  function _clonePoints(points) {
    const result = new Array(points.length);
    for (let i = 0; i < points.length; i++) {
      result[i] = { x: points[i].x, y: points[i].y };
    }
    return result;
  }

  function _pointsEqual(a, b) {
    return a.x === b.x && a.y === b.y;
  }

  /**
   * 规范化点序列：删除末尾与首点重复的闭合点，删除连续重复点。
   * 不修改原数组，不删除普通共线中间点，不改变方向。
   */
  function _normalizePoints(points) {
    const copy = _clonePoints(points);
    if (copy.length > 1 && _pointsEqual(copy[0], copy[copy.length - 1])) {
      copy.pop();
    }
    const cleaned = [];
    for (let i = 0; i < copy.length; i++) {
      const prev = cleaned.length > 0 ? cleaned[cleaned.length - 1] : null;
      if (!prev || !_pointsEqual(prev, copy[i])) {
        cleaned.push(copy[i]);
      }
    }
    return cleaned;
  }

  function _cross(ax, ay, bx, by) {
    return ax * by - ay * bx;
  }

  function _dist(p, q) {
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  function _dist2(p, q) {
    const dx = p.x - q.x;
    const dy = p.y - q.y;
    return dx * dx + dy * dy;
  }

  function _perimeterPixelChain(points) {
    let sum = 0;
    const n = points.length;
    if (n === 0) return 0;
    for (let i = 0; i < n; i++) {
      const p0 = points[i];
      const p1 = points[(i + 1) % n];
      sum += _dist(p0, p1);
    }
    return sum;
  }

  function _polygonCentroid(points) {
    const n = points.length;
    if (n < 3) return null;
    let cx = 0;
    let cy = 0;
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const p0 = points[i];
      const p1 = points[(i + 1) % n];
      const cross = p0.x * p1.y - p0.y * p1.x;
      cx += (p0.x + p1.x) * cross;
      cy += (p0.y + p1.y) * cross;
      sum += cross;
    }
    const signedA = sum / 2;
    if (signedA === 0) return null;
    return { x: cx / (6 * signedA), y: cy / (6 * signedA) };
  }

  function _boundingBox(points) {
    if (points.length === 0) {
      return { x: 0, y: 0, width: 0, height: 0 };
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }

  function _hasSelfContact(points) {
    const n = points.length;
    if (n < 2) return false;
    const map = {};
    for (let i = 0; i < n; i++) {
      const key = points[i].x + ',' + points[i].y;
      if (!map[key]) map[key] = [];
      map[key].push(i);
    }
    for (const key in map) {
      const indices = map[key];
      if (indices.length < 2) continue;
      for (let a = 0; a < indices.length; a++) {
        for (let b = a + 1; b < indices.length; b++) {
          const diff = Math.abs(indices[a] - indices[b]);
          const wrap = n - diff;
          if (diff > 1 && wrap > 1) return true;
        }
      }
    }
    return false;
  }

  function _isAxisAligned(points) {
    const n = points.length;
    for (let i = 0; i < n; i++) {
      const p0 = points[i];
      const p1 = points[(i + 1) % n];
      if (p0.x !== p1.x && p0.y !== p1.y) return false;
    }
    return true;
  }

  function _compressAxisAlignedCorners(points) {
    const n = points.length;
    const corners = [];
    for (let i = 0; i < n; i++) {
      const prev = points[(i - 1 + n) % n];
      const cur = points[i];
      const next = points[(i + 1) % n];
      const dx1 = cur.x - prev.x;
      const dy1 = cur.y - prev.y;
      const dx2 = next.x - cur.x;
      const dy2 = next.y - cur.y;
      if (dx1 * dy2 - dy1 * dx2 !== 0) corners.push(cur);
    }
    return corners;
  }

  function _allRingsOrthogonal(rings) {
    let totalCorners = 0;
    for (let i = 0; i < rings.length; i++) {
      const ring = rings[i];
      if (ring.length < 3) return false;
      if (!_isAxisAligned(ring)) return false;
      if (_hasSelfContact(ring)) return false;
      totalCorners += _compressAxisAlignedCorners(ring).length;
    }
    return totalCorners <= 16;
  }

  function _convexHull(points) {
    const n = points.length;
    if (n <= 1) return points.slice();
    const sorted = points.slice().sort(function (a, b) {
      return a.x === b.x ? a.y - b.y : a.x - b.x;
    });
    const unique = [];
    for (let i = 0; i < sorted.length; i++) {
      if (i === 0 || sorted[i].x !== sorted[i - 1].x || sorted[i].y !== sorted[i - 1].y) {
        unique.push(sorted[i]);
      }
    }
    const m = unique.length;
    if (m <= 1) return unique.slice();
    const lower = [];
    for (let i = 0; i < m; i++) {
      while (lower.length >= 2 &&
        _cross(lower[lower.length - 1].x - lower[lower.length - 2].x,
               lower[lower.length - 1].y - lower[lower.length - 2].y,
               unique[i].x - lower[lower.length - 2].x,
               unique[i].y - lower[lower.length - 2].y) <= 0) {
        lower.pop();
      }
      lower.push(unique[i]);
    }
    const upper = [];
    for (let i = m - 1; i >= 0; i--) {
      while (upper.length >= 2 &&
        _cross(upper[upper.length - 1].x - upper[upper.length - 2].x,
               upper[upper.length - 1].y - upper[upper.length - 2].y,
               unique[i].x - upper[upper.length - 2].x,
               unique[i].y - upper[upper.length - 2].y) <= 0) {
        upper.pop();
      }
      upper.push(unique[i]);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  function _hullPerimeter(hull) {
    return _perimeterPixelChain(hull);
  }

  function _rdpOpen(points, epsilon) {
    const n = points.length;
    if (n <= 2) return points.slice();
    const keep = new Array(n).fill(false);
    keep[0] = true;
    keep[n - 1] = true;
    const stack = [[0, n - 1]];
    while (stack.length > 0) {
      const range = stack.pop();
      const start = range[0];
      const end = range[1];
      const sx = points[start].x;
      const sy = points[start].y;
      const ex = points[end].x;
      const ey = points[end].y;
      const dx = ex - sx;
      const dy = ey - sy;
      const segLen2 = dx * dx + dy * dy;
      let maxDist = -1;
      let index = -1;
      for (let i = start + 1; i < end; i++) {
        let d;
        if (segLen2 === 0) {
          const vx = points[i].x - sx;
          const vy = points[i].y - sy;
          d = Math.sqrt(vx * vx + vy * vy);
        } else {
          const t = ((points[i].x - sx) * dx + (points[i].y - sy) * dy) / segLen2;
          const projX = sx + t * dx;
          const projY = sy + t * dy;
          const vx = points[i].x - projX;
          const vy = points[i].y - projY;
          d = Math.sqrt(vx * vx + vy * vy);
        }
        if (d > maxDist) {
          maxDist = d;
          index = i;
        }
      }
      if (maxDist > epsilon) {
        keep[index] = true;
        stack.push([start, index]);
        stack.push([index, end]);
      }
    }
    const result = [];
    for (let i = 0; i < n; i++) {
      if (keep[i]) result.push(points[i]);
    }
    return result;
  }

  function _rdpClosed(points, epsilon) {
    const n = points.length;
    if (n <= 2) return points.slice();
    const open = points.slice();
    open.push(points[0]);
    const simplified = _rdpOpen(open, epsilon);
    if (simplified.length > 1 && _pointsEqual(simplified[simplified.length - 1], simplified[0])) {
      simplified.pop();
    }
    return simplified;
  }

  function _subpixelPerimeterRing(points, warnings) {
    if (points.length < 3) {
      return { perimeter: _perimeterPixelChain(points), approximation: 'subpixel-grid-fallback' };
    }
    if (_hasSelfContact(points)) {
      _addWarningUnique(warnings, WARN_SUBPIXEL_SELF_CONTACT);
      return { perimeter: _perimeterPixelChain(points), approximation: 'subpixel-grid-fallback' };
    }
    const hull = _convexHull(points);
    const outerArea = Math.abs(_signedShoelace(points));
    const hullArea = Math.abs(_signedShoelace(hull));
    if (hullArea > 0 && outerArea / hullArea >= 0.95) {
      return { perimeter: _hullPerimeter(hull), approximation: 'subpixel-convex-chord' };
    }
    const rdp = _rdpClosed(points, 0.5);
    return { perimeter: _perimeterPixelChain(rdp), approximation: 'subpixel-rdp-0.5px' };
  }

  function _fillGridFromPolygon(points, minX, minY, w, h, grid, value) {
    const n = points.length;
    if (n < 3) return;
    const rows = new Array(h);
    for (let y = 0; y < h; y++) rows[y] = [];
    for (let i = 0; i < n; i++) {
      const p0 = points[i];
      const p1 = points[(i + 1) % n];
      if (p0.x === p1.x) {
        const x = p0.x;
        const yStart = Math.min(p0.y, p1.y);
        const yEnd = Math.max(p0.y, p1.y);
        for (let y = yStart; y < yEnd; y++) {
          const row = y - minY;
          if (row >= 0 && row < h) rows[row].push(x);
        }
      }
    }
    for (let y = 0; y < h; y++) {
      rows[y].sort(function (a, b) { return a - b; });
      for (let k = 0; k < rows[y].length; k += 2) {
        const xStart = rows[y][k];
        const xEnd = rows[y][k + 1];
        if (xEnd === undefined) continue;
        for (let x = xStart; x < xEnd; x++) {
          const col = x - minX;
          if (col >= 0 && col < w) grid[y][col] = value;
        }
      }
    }
  }

  function _gridVal(grid, gx, gy, w, h) {
    if (gx < 0 || gy < 0 || gx >= w || gy >= h) return 0;
    return grid[gy][gx];
  }

  function _croftonPerimeter(outer, holes, holeMode) {
    const bb = _boundingBox(outer);
    const w = Math.max(0, bb.width);
    const h = Math.max(0, bb.height);
    if (w === 0 || h === 0) return 0;
    const grid = new Array(h);
    for (let y = 0; y < h; y++) grid[y] = new Uint8Array(w);
    _fillGridFromPolygon(outer, bb.x, bb.y, w, h, grid, 1);
    if (holeMode === 'preserve') {
      for (let i = 0; i < holes.length; i++) {
        _fillGridFromPolygon(holes[i], bb.x, bb.y, w, h, grid, 0);
      }
    }
    let sum = 0;
    for (let y = 0; y <= h; y++) {
      for (let x = 0; x <= w; x++) {
        const a = _gridVal(grid, x - 1, y - 1, w, h);
        const b = _gridVal(grid, x, y - 1, w, h);
        const c = _gridVal(grid, x - 1, y, w, h);
        const d = _gridVal(grid, x, y, w, h);
        const code = a + 4 * b + 2 * c + 8 * d;
        sum += CROFTON_LUT[code];
      }
    }
    return sum;
  }

  function _rotatingCalipersDiameter(hull) {
    const m = hull.length;
    if (m < 2) return 0;
    if (m === 2) return _dist(hull[0], hull[1]);
    let j = 1;
    let maxD2 = 0;
    for (let i = 0; i < m; i++) {
      const ni = (i + 1) % m;
      while (true) {
        const nj = (j + 1) % m;
        const cur = Math.abs(_cross(hull[ni].x - hull[i].x, hull[ni].y - hull[i].y,
                                    hull[j].x - hull[i].x, hull[j].y - hull[i].y));
        const nxt = Math.abs(_cross(hull[ni].x - hull[i].x, hull[ni].y - hull[i].y,
                                    hull[nj].x - hull[i].x, hull[nj].y - hull[i].y));
        if (nxt > cur + 1e-9) j = nj;
        else break;
      }
      const d2 = _dist2(hull[i], hull[j]);
      if (d2 > maxD2) maxD2 = d2;
    }
    return Math.sqrt(maxD2);
  }

  function _rotatingCalipersMinWidth(hull) {
    const m = hull.length;
    if (m < 2) return 0;
    if (m === 2) return _dist(hull[0], hull[1]);
    let k = 0;
    let maxArea = 0;
    for (let i = 0; i < m; i++) {
      const area = Math.abs(_cross(hull[1].x - hull[0].x, hull[1].y - hull[0].y,
                                   hull[i].x - hull[0].x, hull[i].y - hull[0].y));
      if (area > maxArea) {
        maxArea = area;
        k = i;
      }
    }
    let minWidth = Infinity;
    for (let i = 0; i < m; i++) {
      const ni = (i + 1) % m;
      const ex = hull[ni].x - hull[i].x;
      const ey = hull[ni].y - hull[i].y;
      const elen = Math.sqrt(ex * ex + ey * ey);
      if (elen === 0) continue;
      while (true) {
        const nk = (k + 1) % m;
        const cur = Math.abs(_cross(ex, ey, hull[k].x - hull[i].x, hull[k].y - hull[i].y));
        const nxt = Math.abs(_cross(ex, ey, hull[nk].x - hull[i].x, hull[nk].y - hull[i].y));
        if (nxt > cur + 1e-9) k = nk;
        else break;
      }
      const width = Math.abs(_cross(ex, ey, hull[k].x - hull[i].x, hull[k].y - hull[i].y)) / elen;
      if (width < minWidth) minWidth = width;
    }
    return minWidth === Infinity ? 0 : minWidth;
  }

  function _feretFromHull(hull) {
    return {
      min: _rotatingCalipersMinWidth(hull),
      max: _rotatingCalipersDiameter(hull)
    };
  }

  window.CV_CORE.contours.measureContour = function (contourSet, options) {
    const fnName = 'CV_CORE.contours.measureContour';

    if (typeof types.assertContourSet === 'function') {
      types.assertContourSet(contourSet, fnName);
    }

    let holeMode = 'fill';
    let perimeterMethod = 'crofton';

    if (options !== undefined) {
      if (!_isNonNullObject(options)) {
        throw createError(
          ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
          'Invalid options: expected an object, got ' + options + '.',
          fnName
        );
      }
      if (options.holeMode !== undefined) {
        if (options.holeMode !== 'fill' && options.holeMode !== 'preserve') {
          throw createError(
            ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
            'Invalid holeMode: expected "fill" or "preserve", got "' + options.holeMode + '".',
            fnName
          );
        }
        holeMode = options.holeMode;
      }
      if (options.perimeterMethod !== undefined) {
        if (options.perimeterMethod !== 'pixel-chain' &&
            options.perimeterMethod !== 'crofton' &&
            options.perimeterMethod !== 'subpixel') {
          throw createError(
            ERR.ERR_INVALID_ARGUMENT || 'ERR_INVALID_ARGUMENT',
            'Invalid perimeterMethod: expected "pixel-chain", "crofton" or "subpixel", got "' + options.perimeterMethod + '".',
            fnName
          );
        }
        perimeterMethod = options.perimeterMethod;
      }
    }

    const outer = _normalizePoints(contourSet.outer);
    const holes = [];
    for (let i = 0; i < contourSet.holes.length; i++) {
      holes.push(_normalizePoints(contourSet.holes[i]));
    }

    const warnings = [];

    const outerSignedArea = _signedShoelace(outer);
    if (outer.length >= 3 && outerSignedArea <= 0) {
      _addWarningUnique(warnings, WARN_OUTER_DIR);
    }

    const holeInfos = [];
    for (let i = 0; i < holes.length; i++) {
      const h = holes[i];
      const signed = _signedShoelace(h);
      if (h.length >= 3 && signed >= 0) {
        _addWarningUnique(warnings, WARN_HOLE_DIR);
      }
      const area = Math.abs(signed);
      const centroid = _polygonCentroid(h);
      holeInfos.push({ area: area, centroid: centroid });
    }

    let outerArea = Math.abs(outerSignedArea);
    if (outer.length < 3) {
      outerArea = 0;
      _addWarningUnique(warnings, WARN_DEGENERATE);
    }

    let totalHoleArea = 0;
    for (let i = 0; i < holeInfos.length; i++) totalHoleArea += holeInfos[i].area;

    let area = outerArea;
    if (holeMode === 'preserve') {
      area = outerArea - totalHoleArea;
    }
    if (area < 1e-12) area = 0;

    if (holeMode === 'preserve' && totalHoleArea > outerArea) {
      area = 0;
      _addWarningUnique(warnings, WARN_HOLE_AREA_LARGER);
    }

    let centroid;
    const netArea = holeMode === 'preserve' ? outerArea - totalHoleArea : outerArea;
    if (outer.length >= 3 && netArea > 1e-12) {
      const outerCentroid = _polygonCentroid(outer);
      if (holeMode === 'fill' || totalHoleArea === 0 || holes.length === 0) {
        centroid = outerCentroid;
      } else {
        let cx = outerArea * outerCentroid.x;
        let cy = outerArea * outerCentroid.y;
        for (let i = 0; i < holes.length; i++) {
          const hi = holeInfos[i];
          if (hi.centroid) {
            cx -= hi.area * hi.centroid.x;
            cy -= hi.area * hi.centroid.y;
          }
        }
        centroid = { x: cx / netArea, y: cy / netArea };
      }
    } else {
      const bb = _boundingBox(outer);
      centroid = { x: bb.x + bb.width / 2, y: bb.y + bb.height / 2 };
      if (outer.length >= 3) {
        _addWarningUnique(warnings, WARN_NET_AREA_NONPOSITIVE);
      }
    }

    const boundingBox = _boundingBox(outer);
    const equivalentRadius = area > 0 ? Math.sqrt(area / Math.PI) : 0;

    let perimeter = 0;
    let approximation = '';

    if (outer.length < 3) {
      if (perimeterMethod === 'pixel-chain') approximation = 'pixel-chain-grid-edge';
      else if (perimeterMethod === 'crofton') approximation = 'crofton-4dir';
      else approximation = 'subpixel-grid-fallback';
    } else if (perimeterMethod === 'pixel-chain') {
      perimeter = _perimeterPixelChain(outer);
      if (holeMode === 'preserve') {
        for (let i = 0; i < holes.length; i++) {
          perimeter += _perimeterPixelChain(holes[i]);
        }
      }
      approximation = 'pixel-chain-grid-edge';
      _addWarningUnique(warnings, WARN_PIXEL_CHAIN_GRID);
    } else if (perimeterMethod === 'crofton') {
      const rings = [outer];
      if (holeMode === 'preserve') {
        for (let i = 0; i < holes.length; i++) rings.push(holes[i]);
      }
      if (_allRingsOrthogonal(rings)) {
        for (let i = 0; i < rings.length; i++) {
          perimeter += _perimeterPixelChain(rings[i]);
        }
        approximation = 'crofton-4dir-orthogonal-corrected';
        _addWarningUnique(warnings, WARN_CROFTON_ORTHO_CORRECTED);
      } else {
        perimeter = _croftonPerimeter(outer, holes, holeMode);
        approximation = 'crofton-4dir';
      }
    } else if (perimeterMethod === 'subpixel') {
      const outerRes = _subpixelPerimeterRing(outer, warnings);
      perimeter = outerRes.perimeter;
      approximation = outerRes.approximation;
      if (holeMode === 'preserve') {
        for (let i = 0; i < holes.length; i++) {
          const hr = _subpixelPerimeterRing(holes[i], warnings);
          perimeter += hr.perimeter;
          if (hr.approximation !== approximation) {
            if (approximation.indexOf('mixed') === -1) {
              approximation = 'subpixel-mixed';
            }
          }
        }
      }
    }

    let circularity = 0;
    if (area > 0 && perimeter > 0) {
      const raw = 4 * Math.PI * area / (perimeter * perimeter);
      if (raw > 1) {
        circularity = 1;
        _addWarningUnique(warnings, WARN_CIRCULARITY_CLAMPED);
      } else {
        circularity = raw;
      }
    }
    if (circularity < 0) circularity = 0;

    const feret = _feretFromHull(_convexHull(outer));

    return {
      area: area,
      perimeter: perimeter,
      equivalentRadius: equivalentRadius,
      circularity: circularity,
      centroid: centroid,
      boundingBox: boundingBox,
      feretMin: feret.min,
      feretMax: feret.max,
      perimeterMethod: perimeterMethod,
      approximation: approximation,
      measurementWarnings: warnings
    };
  };
})();
