/**
 * cv-core.types.js
 * VisLab CV_CORE 基础类型、错误机制与运行时验证。
 * 阶段：6A-1A-1
 *
 * 本文件按《VisLab_底层算法重构规格书》冻结以下接口：
 * - ImageWrapper 结构
 * - ContourSet 结构
 * - ContourMeasurements 结构
 * - CVCoreError 错误类
 * - types 命名空间验证函数
 */
(function () {
  'use strict';

  window.CV_CORE = window.CV_CORE || {};
  window.CV_CORE.errors = window.CV_CORE.errors || {};
  window.CV_CORE.types = window.CV_CORE.types || {};

  /**
   * @typedef {Object} Point
   * @property {number} x
   * @property {number} y
   */

  /**
   * @typedef {Object} ROI
   * @property {number} x
   * @property {number} y
   * @property {number} width
   * @property {number} height
   */

  /**
   * @typedef {Object} ImageWrapper
   * @property {number} width
   * @property {number} height
   * @property {Uint8Array|Uint8ClampedArray|Float32Array|Int32Array} data
   * @property {'rgba'|'gray'|'binary'|'label'|'float'} type
   * @property {ROI} [roi]
   */

  /**
   * @typedef {Object} Component
   * @property {number} label
   * @property {number} area
   * @property {number} centroidX
   * @property {number} centroidY
   * @property {ROI} boundingBox
   */

  /**
   * @typedef {Object} ContourSet
   * @property {Point[]} outer
   * @property {Point[][]} holes
   * @property {number} targetLabel
   */

  /**
   * @typedef {Object} ContourMeasurements
   * @property {number} area
   * @property {number} perimeter
   * @property {number} equivalentRadius
   * @property {number} circularity
   * @property {Point} centroid
   * @property {ROI} boundingBox
   * @property {number} feretMin
   * @property {number} feretMax
   * @property {'pixel-chain'|'crofton'|'subpixel'} perimeterMethod
   * @property {string} approximation
   * @property {string[]} measurementWarnings
   */

  /**
   * @typedef {Object} CVCoreErrorData
   * @property {string} code
   * @property {string} message
   * @property {string} functionName
   * @property {*} [details]
   */

  const IMAGE_TYPES = Object.freeze(['rgba', 'gray', 'binary', 'label', 'float']);

  function _isNonEmptyString(value) {
    return typeof value === 'string' && value.length > 0;
  }

  function _isPositiveInteger(n) {
    return typeof n === 'number' && Number.isFinite(n) && n > 0 && Math.floor(n) === n;
  }

  function _isNonNegativeInteger(n) {
    return typeof n === 'number' && Number.isFinite(n) && n >= 0 && Math.floor(n) === n;
  }

  function _isFiniteNumber(n) {
    return typeof n === 'number' && Number.isFinite(n);
  }

  function _createError(code, message, functionName, details) {
    const Ctor = window.CV_CORE.errors.CVCoreError;
    if (typeof Ctor === 'function') {
      return new Ctor(code, message, functionName, details);
    }
    return new Error(message);
  }

  /**
   * CV_CORE 统一错误类。
   */
  class CVCoreError extends Error {
    /**
     * @param {string} code
     * @param {string} message
     * @param {string} functionName
     * @param {*} [details]
     */
    constructor(code, message, functionName, details) {
      if (!_isNonEmptyString(code)) {
        throw new TypeError('CVCoreError: code must be a non-empty string');
      }
      if (!_isNonEmptyString(message)) {
        throw new TypeError('CVCoreError: message must be a non-empty string');
      }
      if (!_isNonEmptyString(functionName)) {
        throw new TypeError('CVCoreError: functionName must be a non-empty string');
      }
      super(message);
      this.name = 'CVCoreError';
      this.code = code;
      this.message = message;
      this.functionName = functionName;
      this.details = details === undefined ? null : details;
      if (typeof Error.captureStackTrace === 'function') {
        Error.captureStackTrace(this, CVCoreError);
      }
    }
  }

  window.CV_CORE.errors.CVCoreError = CVCoreError;

  window.CV_CORE.errors.codes = Object.freeze({
    ERR_INVALID_IMAGE: 'ERR_INVALID_IMAGE',
    ERR_INVALID_IMAGE_TYPE: 'ERR_INVALID_IMAGE_TYPE',
    ERR_INVALID_CONTOURS: 'ERR_INVALID_CONTOURS',
    ERR_INVALID_ARGUMENT: 'ERR_INVALID_ARGUMENT',
    ERR_NOT_IMPLEMENTED: 'ERR_NOT_IMPLEMENTED',
    ERR_MISSING_THRESHOLD: 'ERR_MISSING_THRESHOLD',
    ERR_INVALID_KERNEL: 'ERR_INVALID_KERNEL',
    ERR_INVALID_RADIUS: 'ERR_INVALID_RADIUS',
    ERR_EMPTY_MARKERS: 'ERR_EMPTY_MARKERS',
    ERR_CALIBRATION_FAILED: 'ERR_CALIBRATION_FAILED',
    ERR_NOT_CALIBRATED: 'ERR_NOT_CALIBRATED',
    ERR_NO_TARGET: 'ERR_NO_TARGET'
  });

  /**
   * 工厂函数，用于生成带上下文的 CVCoreError。
   * @param {string} code
   * @param {string} message
   * @param {string} functionName
   * @param {*} [details]
   * @returns {CVCoreError}
   */
  window.CV_CORE.errors.createError = function (code, message, functionName, details) {
    return new CVCoreError(code, message, functionName, details);
  };

  /**
   * 判断对象是否符合 ImageWrapper 结构。
   * @param {*} obj
   * @returns {boolean}
   */
  function isImageWrapper(obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (!_isPositiveInteger(obj.width) || !_isPositiveInteger(obj.height)) return false;
    if (IMAGE_TYPES.indexOf(obj.type) === -1) return false;

    const data = obj.data;
    if (!data || typeof data.length !== 'number') return false;

    const expectedLen = obj.type === 'rgba' ? obj.width * obj.height * 4 : obj.width * obj.height;
    if (data.length !== expectedLen) return false;

    if (obj.type === 'rgba') {
      if (!(data instanceof Uint8Array) && !(data instanceof Uint8ClampedArray)) return false;
    } else if (obj.type === 'gray' || obj.type === 'float') {
      if (!(data instanceof Float32Array)) return false;
    } else if (obj.type === 'binary') {
      if (!(data instanceof Uint8Array)) return false;
      for (let i = 0; i < data.length; i++) {
        if (data[i] !== 0 && data[i] !== 1) return false;
      }
    } else if (obj.type === 'label') {
      if (!(data instanceof Int32Array)) return false;
    }

    return true;
  }

  /**
   * 断言 ImageWrapper 合法，否则抛出 CVCoreError。
   * @param {*} value
   * @param {'rgba'|'gray'|'binary'|'label'|'float'} [expectedType]
   * @param {string} [functionName='assertImageWrapper']
   */
  function assertImageWrapper(value, expectedType, functionName) {
    const fn = _isNonEmptyString(functionName) ? functionName : 'assertImageWrapper';
    if (!isImageWrapper(value)) {
      throw _createError(
        'ERR_INVALID_IMAGE',
        'Invalid ImageWrapper: expected {width, height, type, data} with consistent dimensions and typed array.',
        fn
      );
    }
    if (expectedType !== undefined && expectedType !== null && value.type !== expectedType) {
      throw _createError(
        'ERR_INVALID_IMAGE_TYPE',
        'Invalid ImageWrapper type: expected ' + expectedType + ', got ' + value.type + '.',
        fn
      );
    }
  }

  /**
   * 判断点是否符合 Point 结构。
   * @param {*} p
   * @returns {boolean}
   */
  function _isPoint(p) {
    return !!p && typeof p === 'object' && _isFiniteNumber(p.x) && _isFiniteNumber(p.y);
  }

  /**
   * 判断对象是否符合 ContourSet 结构。
   * @param {*} obj
   * @returns {boolean}
   */
  function isContourSet(obj) {
    if (!obj || typeof obj !== 'object') return false;
    if (!_isPositiveInteger(obj.targetLabel)) return false;
    if (!Array.isArray(obj.outer)) return false;
    if (!Array.isArray(obj.holes)) return false;

    for (let i = 0; i < obj.outer.length; i++) {
      if (!_isPoint(obj.outer[i])) return false;
    }
    for (let i = 0; i < obj.holes.length; i++) {
      const hole = obj.holes[i];
      if (!Array.isArray(hole)) return false;
      for (let j = 0; j < hole.length; j++) {
        if (!_isPoint(hole[j])) return false;
      }
    }
    return true;
  }

  /**
   * 断言 ContourSet 合法，否则抛出 CVCoreError。
   * @param {*} value
   * @param {string} [functionName='assertContourSet']
   */
  function assertContourSet(value, functionName) {
    const fn = _isNonEmptyString(functionName) ? functionName : 'assertContourSet';
    if (!isContourSet(value)) {
      throw _createError(
        'ERR_INVALID_CONTOURS',
        'Invalid ContourSet: expected {outer: Point[], holes: Point[][], targetLabel: positive integer}.',
        fn
      );
    }
  }

  /**
   * 断言值为有限数字，否则抛出 CVCoreError。
   * @param {*} value
   * @param {string} [parameterName]
   * @param {string} [functionName='assertFiniteNumber']
   */
  function assertFiniteNumber(value, parameterName, functionName) {
    const fn = _isNonEmptyString(functionName) ? functionName : 'assertFiniteNumber';
    if (!_isFiniteNumber(value)) {
      const param = _isNonEmptyString(parameterName) ? parameterName : 'value';
      throw _createError(
        'ERR_INVALID_ARGUMENT',
        'Expected a finite number for parameter "' + param + '" in ' + fn + ', got ' + (typeof value) + '.',
        fn
      );
    }
  }

  // 注册到 types 命名空间（主要暴露位置）
  window.CV_CORE.types.isImageWrapper = isImageWrapper;
  window.CV_CORE.types.assertImageWrapper = assertImageWrapper;
  window.CV_CORE.types.isContourSet = isContourSet;
  window.CV_CORE.types.assertContourSet = assertContourSet;
  window.CV_CORE.types.assertFiniteNumber = assertFiniteNumber;

  // 保留根对象别名，确保不作为唯一注册位置
  window.CV_CORE.isImageWrapper = isImageWrapper;
  window.CV_CORE.assertImageWrapper = assertImageWrapper;
  window.CV_CORE.isContourSet = isContourSet;
  window.CV_CORE.assertContourSet = assertContourSet;
  window.CV_CORE.assertFiniteNumber = assertFiniteNumber;
})();
