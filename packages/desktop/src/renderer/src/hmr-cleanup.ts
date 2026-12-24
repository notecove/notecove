/**
 * Clean up react-dnd HTML5Backend global state during Vite HMR to prevent
 * "Cannot have two HTML5 backends at the same time" errors on hot reload.
 *
 * This is in a separate file because import.meta.hot is Vite-only syntax
 * that Jest cannot parse. Jest mocks this module via moduleNameMapper.
 */
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    // HTML5Backend sets this flag on window during setup() and checks it to
    // prevent duplicate backends. Clearing it allows the new module to set up cleanly.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const w = window as any;
    if (w.__isReactDndBackendSetUp) {
      w.__isReactDndBackendSetUp = false;
    }
  });
}
