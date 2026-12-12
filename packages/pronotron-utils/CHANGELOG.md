# @pronotron/utils

## 1.1.2

### Patch Changes

- Fixed `isTouchDevice()` throwing where `window` or `matchMedia` is missing.

## 1.1.1

### Patch Changes

- Fix `PronotronAnimator` crashing or corrupting state when animation callbacks call `add()` / `remove()` during `tick()`.

## 1.1.0

### Minor Changes

- Added fast-forward support to `PronotronAnimator`.
- Fixed a ghost memory offset issue in `Animator.tick()`.
- Improved internal performance of `IDPool`.
- Implemented allocation-free iteration in `NativeControlTable`.
- Expanded test coverage.

## 1.0.1

### Patch Changes

- 50b470c:
  - Improved animation types.
  - `Clock` now expects a `now()` function via dependency injection.
  - Improved test coverage.

## 1.0.0

### Major Changes

- First major release

## 0.0.1-beta.6

### Patch Changes

**Animator**

- Rename: PronotronAnimationController → PronotronAnimator
- Rename: timeStyle → autoPause boolean
- Rename: 'addAnimation' → 'add', 'removeAnimation' -> 'remove'
- Add: delay property support
- Add: onBegin callback

**Clock**

- Add: getTime() method — returns two elapsed time values
- Docs: Improved code documentation and type safety

**NativeControlTable**

- Rename: 'addSlot' → 'add', 'removeSlot' → 'remove', 'modifySlotByID' → 'modifyByID', 'modifySlotByPosition' → 'modifyByPosition', ..., removed redundant 'slot' prefix from all method names.

**IDPool**

- Rename: 'getID' → 'get', 'consumeID' → 'consume', ..., removed redundant ID suffix from method names.

## 0.0.1-beta.5

### Patch Changes

- Added clear, concise descriptions for all public and private methods.
- Documented parameters, return values, and behavior.
- Prepared for version 0.0.1-beta.5.

## 0.0.1-beta.4

### Patch Changes

- Beta 4

## 0.0.1-beta.3

### Patch Changes

- Bugs fixed

## 0.0.1-beta.2

### Patch Changes

- Dependencies fixed

## 0.0.1-beta.1

### Patch Changes

- Dependencies fixed

## 0.0.1-beta.0

### Patch Changes

- Initial versions
