import { arrayMove } from '../array-move';

describe('arrayMove', () => {
  it('should move an element forward', () => {
    expect(arrayMove([1, 2, 3, 4], 0, 2)).toEqual([2, 3, 1, 4]);
  });

  it('should move an element backward', () => {
    expect(arrayMove([1, 2, 3, 4], 2, 0)).toEqual([3, 1, 2, 4]);
  });

  it('should move first to last', () => {
    expect(arrayMove([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
  });

  it('should move last to first', () => {
    expect(arrayMove([1, 2, 3], 2, 0)).toEqual([3, 1, 2]);
  });

  it('should return same array when fromIndex equals toIndex', () => {
    const arr = [1, 2, 3];
    expect(arrayMove(arr, 1, 1)).toEqual([1, 2, 3]);
  });

  it('should not mutate the original array', () => {
    const arr = [1, 2, 3];
    arrayMove(arr, 0, 2);
    expect(arr).toEqual([1, 2, 3]);
  });

  it('should work with objects', () => {
    const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    const result = arrayMove(items, 2, 0);
    expect(result.map((i) => i.id)).toEqual(['c', 'a', 'b']);
  });

  it('should handle adjacent moves', () => {
    expect(arrayMove([1, 2, 3, 4], 1, 2)).toEqual([1, 3, 2, 4]);
    expect(arrayMove([1, 2, 3, 4], 2, 1)).toEqual([1, 3, 2, 4]);
  });
});
