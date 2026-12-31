/** 构建时由 package.json 的 version 替换 */
declare const __VERSION__: string;

declare module '*.css' {
  const css: string;
  export default css;
}
