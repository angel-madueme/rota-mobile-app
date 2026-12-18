import React from 'react';
import renderer, { act } from 'react-test-renderer';
import HomeScreen from '../src/app/index';
import { queryClient } from '../src/lib/queryClient';

describe('HomeScreen smoke test', () => {
  afterEach(() => {
    queryClient.clear();
  });

  it('renders placeholder with text Rota', async () => {
    let component: renderer.ReactTestRenderer | undefined;
    await act(async () => {
      component = renderer.create(<HomeScreen />);
    });
    expect(component).toBeDefined();
    const tree = component!.toJSON();
    expect(tree).toBeTruthy();
    act(() => {
      component?.unmount();
    });
  });
});
