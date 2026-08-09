/**
 * index.js
 * VisLab CV_CORE 模块入口与诊断工具。
 * 阶段：6A-1A-3C-2
 *
 * 本文件在保持子命名空间的同时，建立根级别名并暴露自检能力。
 */
(function () {
  'use strict';

  window.CV_CORE = window.CV_CORE || {};

  window.CV_CORE.version = '6A-1A-3C-2';

  // 确保所有子命名空间存在
  window.CV_CORE.types = window.CV_CORE.types || {};
  window.CV_CORE.basic = window.CV_CORE.basic || {};
  window.CV_CORE.components = window.CV_CORE.components || {};
  window.CV_CORE.contours = window.CV_CORE.contours || {};
  window.CV_CORE.advanced = window.CV_CORE.advanced || {};
  window.CV_CORE.errors = window.CV_CORE.errors || {};
  window.CV_CORE.diagnostics = window.CV_CORE.diagnostics || {};

  const REQUIRED_NAMESPACES = ['types', 'basic', 'components', 'contours', 'advanced', 'errors', 'diagnostics'];

  const BASIC_FUNCTIONS = ['toGrayscale', 'filter', 'threshold', 'morphology', 'fillHoles'];
  const COMPONENTS_FUNCTIONS = ['connectedComponents', 'removeBorderObjects'];
  const CONTOURS_FUNCTIONS = ['traceContours', 'measureContour'];
  const ADVANCED_FUNCTIONS = ['distanceTransform', 'watershed', 'skeletonize', 'pruneSkeleton', 'measureSkeleton'];

  const ROOT_ALIASES = [
    'toGrayscale',
    'filter',
    'threshold',
    'morphology',
    'fillHoles',
    'connectedComponents',
    'removeBorderObjects',
    'traceContours',
    'measureContour',
    'distanceTransform',
    'watershed',
    'skeletonize',
    'pruneSkeleton',
    'measureSkeleton'
  ];

  /**
   * 建立根级别名。
   */
  function _setupRootAliases() {
    var map = {
      toGrayscale: window.CV_CORE.basic.toGrayscale,
      filter: window.CV_CORE.basic.filter,
      threshold: window.CV_CORE.basic.threshold,
      morphology: window.CV_CORE.basic.morphology,
      fillHoles: window.CV_CORE.basic.fillHoles,
      connectedComponents: window.CV_CORE.components.connectedComponents,
      removeBorderObjects: window.CV_CORE.components.removeBorderObjects,
      traceContours: window.CV_CORE.contours.traceContours,
      measureContour: window.CV_CORE.contours.measureContour,
      distanceTransform: window.CV_CORE.advanced.distanceTransform,
      watershed: window.CV_CORE.advanced.watershed,
      skeletonize: window.CV_CORE.advanced.skeletonize,
      pruneSkeleton: window.CV_CORE.advanced.pruneSkeleton,
      measureSkeleton: window.CV_CORE.advanced.measureSkeleton
    };
    for (var i = 0; i < ROOT_ALIASES.length; i++) {
      var name = ROOT_ALIASES[i];
      if (!window.CV_CORE[name]) {
        window.CV_CORE[name] = map[name];
      }
    }
  }

  _setupRootAliases();

  /**
   * 返回各子模块的加载状态。
   * @returns {Object.<string, boolean>}
   */
  window.CV_CORE.diagnostics.getModuleStatus = function () {
    const status = {};
    for (let i = 0; i < REQUIRED_NAMESPACES.length; i++) {
      const ns = REQUIRED_NAMESPACES[i];
      const obj = window.CV_CORE[ns];
      status[ns] = !!(obj && typeof obj === 'object');
    }
    return status;
  };

  /**
   * 执行自检，返回所有检查项及总体结果。
   * @returns {{passed: boolean, checks: Array<{name: string, passed: boolean, message: string}>}}
   */
  window.CV_CORE.diagnostics.selfCheck = function () {
    const checks = [];

    function add(name, passed, message) {
      checks.push({ name: name, passed: !!passed, message: message || '' });
    }

    add('CV_CORE root exists', window.CV_CORE, 'window.CV_CORE 必须存在');
    add('CV_CORE version is 6A-1A-3C-2', window.CV_CORE.version === '6A-1A-3C-2', '版本号应为 6A-1A-3C-2');

    for (let i = 0; i < REQUIRED_NAMESPACES.length; i++) {
      const ns = REQUIRED_NAMESPACES[i];
      const exists = !!(window.CV_CORE[ns] && typeof window.CV_CORE[ns] === 'object');
      add('namespace ' + ns + ' exists', exists, '子命名空间 ' + ns + ' 必须存在');
    }

    function checkFunctions(namespace, names, label) {
      for (let i = 0; i < names.length; i++) {
        const fn = names[i];
        const exists = typeof window.CV_CORE[namespace][fn] === 'function';
        add(label + '.' + fn + ' exists', exists, label + '.' + fn + ' 必须存在');
      }
    }

    checkFunctions('basic', BASIC_FUNCTIONS, 'basic');
    checkFunctions('components', COMPONENTS_FUNCTIONS, 'components');
    checkFunctions('contours', CONTOURS_FUNCTIONS, 'contours');
    checkFunctions('advanced', ADVANCED_FUNCTIONS, 'advanced');

    for (let i = 0; i < ROOT_ALIASES.length; i++) {
      const name = ROOT_ALIASES[i];
      const exists = typeof window.CV_CORE[name] === 'function';
      add('root alias ' + name + ' exists', exists, '根级别名 ' + name + ' 必须存在');
    }

    const CVCoreError = window.CV_CORE.errors && window.CV_CORE.errors.CVCoreError;
    let canInstantiateError = false;
    try {
      if (typeof CVCoreError === 'function') {
        const err = new CVCoreError('TEST', 'test', 'selfCheck');
        canInstantiateError = err instanceof Error && err.name === 'CVCoreError' && err.code === 'TEST' && err.details === null;
      }
    } catch (e) {
      canInstantiateError = false;
    }
    add('CVCoreError can be instantiated', canInstantiateError, 'CVCoreError 必须继承 Error 且字段正确');

    add('createError exists', typeof window.CV_CORE.errors.createError === 'function', 'createError 工厂函数必须存在');

    const validators = ['isImageWrapper', 'assertImageWrapper', 'isContourSet', 'assertContourSet', 'assertFiniteNumber'];
    for (let i = 0; i < validators.length; i++) {
      const fn = validators[i];
      const exists = typeof window.CV_CORE.types[fn] === 'function';
      add('types.' + fn + ' exists', exists, 'types 验证函数 ' + fn + ' 必须存在');
    }

    // ============== 阶段 6A-1A-1 advanced 算法烟雾测试 ==============
    function _smokeBinary(width, height, fill) {
      const data = new Uint8Array(width * height);
      if (fill) {
        for (let i = 0; i < data.length; i++) data[i] = 1;
      } else {
        for (let y = 1; y < height - 1; y++) {
          for (let x = 1; x < width - 1; x++) data[y * width + x] = 1;
        }
      }
      return { width: width, height: height, type: 'binary', data: data };
    }

    function _smokeLabel(width, height, label) {
      const data = new Int32Array(width * height);
      data[Math.floor(height / 2) * width + Math.floor(width / 2)] = label;
      return { width: width, height: height, type: 'label', data: data };
    }

    function _runSmoke(name, fn) {
      try {
        fn();
        add('advanced.smoke.' + name, true, '');
      } catch (e) {
        add('advanced.smoke.' + name, false, (e && e.message) ? String(e.message) : String(e));
      }
    }

    _runSmoke('distanceTransform', function () {
      const src = _smokeBinary(5, 5, false);
      const dt = window.CV_CORE.advanced.distanceTransform(src);
      if (dt.type !== 'float') throw new Error('type mismatch');
      if (dt.width !== 5 || dt.height !== 5) throw new Error('size mismatch');
      if (!(dt.data instanceof Float32Array)) throw new Error('data type mismatch');
      if (dt.data[12] === 0) throw new Error('center distance unexpectedly zero');
    });

    _runSmoke('watershed', function () {
      const mask = _smokeBinary(5, 5, false);
      const markers = _smokeLabel(5, 5, 1);
      const result = window.CV_CORE.advanced.watershed(mask, markers);
      if (result.labels.type !== 'label') throw new Error('labels type mismatch');
      if (result.mask.type !== 'binary') throw new Error('mask type mismatch');
      if (!Array.isArray(result.components)) throw new Error('components missing');
      if (result.components.length === 0) throw new Error('no components');
    });

    _runSmoke('skeletonize', function () {
      const src = _smokeBinary(5, 5, true);
      const skel = window.CV_CORE.advanced.skeletonize(src);
      if (skel.type !== 'binary') throw new Error('type mismatch');
      if (!(skel.data instanceof Uint8Array)) throw new Error('data type mismatch');
    });

    _runSmoke('pruneSkeleton', function () {
      const src = _smokeBinary(5, 5, true);
      const skel = window.CV_CORE.advanced.skeletonize(src);
      const pruned = window.CV_CORE.advanced.pruneSkeleton(skel, 1);
      if (pruned.type !== 'binary') throw new Error('type mismatch');
      if (pruned.width !== 5 || pruned.height !== 5) throw new Error('size mismatch');
    });

    _runSmoke('measureSkeleton', function () {
      const src = _smokeBinary(5, 5, true);
      const skel = window.CV_CORE.advanced.skeletonize(src);
      const m = window.CV_CORE.advanced.measureSkeleton(skel);
      if (typeof m.totalLength !== 'number') throw new Error('missing totalLength');
      if (typeof m.branchCount !== 'number') throw new Error('missing branchCount');
      if (typeof m.endpoints !== 'number') throw new Error('missing endpoints');
      if (typeof m.branchPoints !== 'number') throw new Error('missing branchPoints');
      if (!Array.isArray(m.segments)) throw new Error('missing segments');
    });

    let allPassed = true;
    for (let i = 0; i < checks.length; i++) {
      if (!checks[i].passed) {
        allPassed = false;
        break;
      }
    }

    return { passed: allPassed, checks: checks };
  };
})();
