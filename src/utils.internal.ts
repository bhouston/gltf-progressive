import { Texture } from "three";

const debug = getParam("debugprogressive");

export function isDebugMode() {
    return debug;
}

export function getParam(name: string): boolean | string {
    if (typeof window === "undefined") return false;
    const url = new URL(window.location.href);
    const param = url.searchParams.get(name);
    return parseParam(param);
}

/**
 * The value of a query parameter: `?name` turns it on, `?name=0` and `?name=false` turn it off, and any other value is returned as it is.
 * @ensures missing: implies(param === null, result === false)
 * @ensures off: implies(param === '0' || param === 'false', result === false)
 * @ensures on: implies(param === '', result === true)
 * @ensures value: implies(param !== null && param !== '' && param !== '0' && param !== 'false', result === param)
 */
export function parseParam(param: string | null): boolean | string {
    if (param == null || param === "0" || param === "false") return false;
    if (param === "") return true;
    return param;
}

/**
 * Resolves the path of a LOD file, which is relative to the file that refers to it.
 * @ensures noSource: implies(source === undefined, result === uri)
 * @ensures absolute: implies(uri.startsWith('https://') || uri.startsWith('http://') || uri.startsWith('data:') || uri.startsWith('blob:'), result === uri)
 * @ensures folder: implies(source !== undefined && source.includes('/') && !uri.startsWith('/') && !uri.startsWith('./') && !uri.startsWith('http') && !uri.startsWith('data:') && !uri.startsWith('blob:'), result === source.substring(0, source.lastIndexOf('/') + 1) + uri)
 */
export function resolveUrl(source: string | undefined, uri: string): string {
    if (uri === undefined || source === undefined) {
        return uri;
    }
    if (uri.startsWith("./") ||
        uri.startsWith("http") ||
        uri.startsWith("data:") ||
        uri.startsWith("blob:")
    ) {
        return uri;
    }
    // TODO: why not just use new URL(uri, source).href ?
    const pathIndex = source.lastIndexOf("/");
    if (pathIndex >= 0) {
        // Take the source uri as the base path
        const basePath = source.substring(0, pathIndex + 1);
        // make sure we don't have double slashes
        let path = uri;
        /**
         * @invariant uri.startsWith('/') || path === uri
         * @decreases path.length
         */
        while (basePath.endsWith("/") && path.startsWith("/")) path = path.substring(1);
        // Append the relative uri
        const newUri = basePath + path;
        // newUri = new URL(newUri, globalThis.location.href).href;
        return newUri;
    }
    return uri;
}


/** Check if the current device is a mobile device. 
 * @returns `true` if it's a phone or tablet 
 */
export function isMobileDevice() {
    if (_ismobile !== undefined) return _ismobile;
    _ismobile = isMobileUserAgent(navigator.userAgent);
    if (getParam("debugprogressive")) console.log("[glTF Progressive]: isMobileDevice", _ismobile);
    return _ismobile;
}
let _ismobile: boolean | undefined;

/**
 * @ensures phone: implies(userAgent.includes('iPhone') || userAgent.includes('iPod') || userAgent.includes('IEMobile'), result)
 * @ensures tablet: implies(userAgent.includes('iPad') || userAgent.includes('Android'), result)
 * @ensures desktop: implies(userAgent === 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' || userAgent === 'Mozilla/5.0 (X11; Linux x86_64)', !result)
 */
export function isMobileUserAgent(userAgent: string): boolean {
    return /iPhone|iPad|iPod|Android|IEMobile/i.test(userAgent);
}

/**
 * Check if we are running in a development server (localhost or ip address).
 * @returns `true` if we are running in a development server (localhost or ip address).
 */
export function isDevelopmentServer() {
    if (typeof window === "undefined") return false;
    const url = new URL(window.location.href);
    return isDevelopmentHost(url.hostname);
}

/**
 * @ensures localhost: implies(hostname === 'localhost', result)
 * @ensures ipv4: implies(hostname === '127.0.0.1' || hostname === '192.168.178.20', result)
 * @ensures domain: implies(hostname.endsWith('.com') || hostname.endsWith('.tools'), !result)
 */
export function isDevelopmentHost(hostname: string): boolean {
    const isLocalhostOrIpAddress = hostname === "localhost" || /^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname);
    const isDevelopment = hostname === "127.0.0.1" || isLocalhostOrIpAddress;
    return isDevelopment;
}




// #region Promise Queue

export type SlotReturnValue<T = any> = { use?: ((promise: Promise<T>) => void) };


/**
 * A promise queue that limits the number of concurrent promises.
 * Use the `slot` method to request a slot for a promise with a specific key. The returned promise resolves to an object with a `use` method that can be called to add the promise to the queue.
 */
export class PromiseQueue<T = any> {

    private readonly _running: Map<string, Promise<T>> = new Map();
    private readonly _queue: Array<{ key: string, resolve: (value: SlotReturnValue<T>) => void }> = [];
    public debug: boolean = false;

    constructor(public maxConcurrent: number, opts: { debug?: boolean } = {}) {
        this.debug = opts.debug ?? false;
        if (typeof window !== "undefined") window.requestAnimationFrame(this.tick);
    }

    private tick = () => {
        this.internalUpdate();
        setTimeout(this.tick, 10);
    }

    /**
     * Request a slot for a promise with a specific key. This function returns a promise with a `use` method that can be called to add the promise to the queue.
     */
    slot(key: string): Promise<SlotReturnValue<T>> {
        if (this.debug) console.debug(`[PromiseQueue]: Requesting slot for key ${key}, running: ${this._running.size}, waiting: ${this._queue.length}`);
        return new Promise<SlotReturnValue<T>>((resolve) => {
            this._queue.push({ key, resolve });
        });
    }

    private add(key: string, promise: Promise<T>) {
        if (this._running.has(key)) return;
        this._running.set(key, promise);
        promise.finally(() => {
            this._running.delete(key);
            if (this.debug) console.debug(`[PromiseQueue]: Promise finished now running: ${this._running.size}, waiting: ${this._queue.length}. (finished ${key})`);
        });

        if (this.debug) console.debug(`[PromiseQueue]: Added new promise, now running: ${this._running.size}, waiting: ${this._queue.length}. (added ${key})`);
    }

    private internalUpdate() {
        // Run for as many free slots as we can
        const diff = this.maxConcurrent - this._running.size;
        for (let i = 0; i < diff && this._queue.length > 0; i++) {
            if (this.debug) console.debug(`[PromiseQueue]: Running ${this._running.size} promises, waiting for ${this._queue.length} more.`);
            const { key, resolve } = this._queue.shift()!;
            resolve({
                use: (promise) => this.add(key, promise)
            })
        }
    }

}



// #region Texture Memory

export function determineTextureMemoryInBytes(texture: Texture): number {
    const width = texture.image?.width ?? 0;
    const height = texture.image?.height ?? 0;
    const depth = texture.image?.depth ?? 1;
    const mipLevels = getMipLevelCount(width, height, depth);
    const bytesPerPixel = getBytesPerPixel(texture);
    return getMipChainBytes(width * height * depth * bytesPerPixel, mipLevels);
}

/**
 * The number of mip levels down to a single pixel.
 * @requires Number.isFinite(width) && Number.isFinite(height) && Number.isFinite(depth) && depth >= 1
 * @ensures atLeastOne: result >= 1
 * @ensures onePixel: implies(width === 1 && height === 1 && depth === 1, result === 1)
 */
export function getMipLevelCount(width: number, height: number, depth: number): number {
    return Math.floor(Math.log2(Math.max(width, height, depth))) + 1;
}

/**
 * The size of a texture with all its mip levels, from the size of the largest one. Each level has a quarter of the size of the one before.
 * @requires 0 <= largestLevelBytes && largestLevelBytes <= 1e15
 * @requires 1 <= mipLevels && mipLevels <= 32
 * @ensures empty: implies(largestLevelBytes === 0, result === 0)
 * @ensures oneLevel: implies(mipLevels === 1 && largestLevelBytes === 4, result === 4)
 * @ensures nonNegative: result >= 0
 */
export function getMipChainBytes(largestLevelBytes: number, mipLevels: number): number {
    const totalBytes = (largestLevelBytes * (1 - Math.pow(0.25, mipLevels))) / (1 - 0.25);
    return totalBytes;
}

/**
 * The size of a pixel. The numbers are the constants of three.js.
 * @requires texture.format < 1028 || texture.format > 1032
 * @ensures range: 1 <= result && result <= 16
 * @ensures rgb: implies(texture.format === 1022 && texture.type === 1009, result === 3)
 * @ensures rgba: implies(texture.format === 1023 && texture.type === 1009, result === 4)
 * @ensures rgbaInteger: implies(texture.format === 1033 && texture.type === 1009, result === 4)
 * @ensures half: implies(texture.format === 1023 && texture.type === 1016, result === 8)
 * @ensures float: implies(texture.format === 1023 && texture.type === 1015, result === 16)
 */
function getBytesPerPixel(texture: Texture): number {
    // Determine channel count from format
    let channels = 4; // Default RGBA
    const format = texture.format;
    if (format === 1024) channels = 1; // RedFormat
    else if (format === 1025) channels = 1; // RedIntegerFormat
    else if (format === 1026) channels = 2; // RGFormat
    else if (format === 1027) channels = 2; // RGIntegerFormat
    else if (format === 1022) channels = 3; // RGBFormat
    else if (format === 1029) channels = 3; // RGBIntegerFormat
    else if (format === 1023) channels = 4; // RGBAFormat
    else if (format === 1033) channels = 4; // RGBAIntegerFormat

    // Determine bytes per channel from type
    let bytesPerChannel = 1; // UnsignedByteType default
    const type = texture.type;
    if (type === 1009) bytesPerChannel = 1; // UnsignedByteType
    else if (type === 1010) bytesPerChannel = 1; // ByteType
    else if (type === 1011) bytesPerChannel = 2; // ShortType
    else if (type === 1012) bytesPerChannel = 2; // UnsignedShortType
    else if (type === 1013) bytesPerChannel = 4; // IntType
    else if (type === 1014) bytesPerChannel = 4; // UnsignedIntType
    else if (type === 1015) bytesPerChannel = 4; // FloatType
    else if (type === 1016) bytesPerChannel = 2; // HalfFloatType

    const bytesPerPixel = channels * bytesPerChannel;
    return bytesPerPixel;
}


// #region GPU

let rendererInfo: undefined | null | {
    vendor?: string,
    renderer?: string,
    estimatedMemory: number
};

/**
 * Detect the GPU memory of the current device. This is a very rough estimate based on the renderer information, and may not be accurate. It returns the estimated memory in MB, or `undefined` if it cannot be detected.
 */
export function detectGPUMemory(): number | undefined {
    if (rendererInfo !== undefined) {
        return rendererInfo?.estimatedMemory;
    }

    const canvas = document.createElement('canvas');
    const powerPreference = "high-performance";
    const gl = canvas.getContext('webgl', { powerPreference }) || canvas.getContext('experimental-webgl', { powerPreference });
    if (!gl) {
        return undefined;
    }
    if ("getExtension" in gl) {
        const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
        if (debugInfo) {
            const vendor = gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL);
            const renderer = gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL);
            // Estimate memory based on renderer information (this is a very rough estimate)
            const estimatedMemory = estimateGPUMemory(renderer);
            rendererInfo = { vendor, renderer, estimatedMemory };
            return estimatedMemory;
        }
    }
    else {
        rendererInfo = null;
    }

    return undefined;
}

/**
 * A rough estimate of the GPU memory in MB.
 * @ensures range: 512 <= result && result <= 2048
 * @ensures nvidia: implies(renderer.includes('NVIDIA'), result === 2048)
 * @ensures amd: implies(renderer === 'AMD Radeon RX 6800 XT', result === 1024)
 * @ensures intel: implies(renderer === 'Intel(R) Iris(TM) Plus Graphics 640', result === 512)
 */
export function estimateGPUMemory(renderer: string): number {
    let estimatedMemory = 512;
    if (/NVIDIA/i.test(renderer)) {
        estimatedMemory = 2048;
    } else if (/AMD/i.test(renderer)) {
        estimatedMemory = 1024;
    } else if (/Intel/i.test(renderer)) {
        estimatedMemory = 512;
    }
    return estimatedMemory;
}
