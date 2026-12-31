# VerifyScript contracts

The JSDoc comments with `@requires` and `@ensures` in `src` are contracts. [VerifyScript](https://www.npmjs.com/package/verifyscript) proves them for every allowed input.

```sh
npm ci
npm run verify
```

The check verifies 36 functions.

The contracts cover the choice of the level of detail for meshes and textures, the size and position of an object on the screen, the update interval, the frames in which a group captures promises, cache keys and versions of LOD files, the resolution of LOD paths, the memory of a texture, the estimate of the GPU memory, and the tests of hosts, user agents and URL parameters.

Most of these functions are calculations that this branch moves out of a larger function. The larger functions call them, so the behavior is the same.

`node --test verifyscript.test.mjs` tries the contracts with generated inputs.
