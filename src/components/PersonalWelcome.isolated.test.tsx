import React from 'react';
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, cleanup, render, screen, within, waitFor } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { PersonalWelcome } from './PersonalWelcome';
import { HISTORY_KEY, makeSnapshot, readSnapshot } from '@/lib/personal-welcome';

const t = new Date('2026-12-29T15:00:00Z').getTime();
const props = { readingDate: '2027-01-02', readingKey: 'Shemos', publishedIds:['a','b','c'], catalogueFresh:true, referenceTime:t, holidayCollection:false, yomKippur:false };
const old = makeSnapshot(props.readingDate, props.readingKey, ['a'])!;
const visited = () => localStorage.setItem(HISTORY_KEY, JSON.stringify(old));
const locks = (request: any) => Object.defineProperty(navigator,'locks',{configurable:true,value:{request}});
const sequential = () => {
  let q = Promise.resolve();
  locks((_key:string,fn:()=>void) => {const run=q.then(fn);q=run.catch(()=>{});return run;});
};
const welcome = () => within(screen.getByRole('region',{name:'Welcome'}));
const news = () => welcome().queryByText(/new publications? since your last visit/i);
beforeEach(()=>{localStorage.clear();vi.spyOn(Date,'now').mockReturnValue(t);vi.setSystemTime(t);sequential();});
afterEach(()=>{cleanup();vi.useRealTimers();vi.restoreAllMocks();delete (navigator as any).locks;});
describe('Concept A actual React welcome with isolated storage',()=>{
  it('first visit shows greeting and local time but no fabricated addition count',async()=>{
    render(<PersonalWelcome {...props}/>);
    await waitFor(()=>expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids).toEqual(['a','b','c']));
    expect(welcome().getByText(/Good morning! We're glad you're here/)).toBeTruthy();
    expect(welcome().getByText(/Tuesday, Dec 29/)).toBeTruthy();
    expect(news()).toBeNull();
    expect(welcome().queryByRole('button')).toBeNull();
  });
  it('returning visitor receives only actual distinct additions',async()=>{
    visited();render(<PersonalWelcome {...props} publishedIds={['a','b','b','c']}/>);
    expect(await welcome().findByText('2 new publications since your last visit.')).toBeTruthy();
    expect(welcome().getByText(/Welcome back/)).toBeTruthy();
  });
  it('singular wording; another visit does not count the same addition again',async()=>{
    visited();const first=render(<PersonalWelcome {...props} publishedIds={['a','b']}/>);
    expect(await welcome().findByText('1 new publication since your last visit.')).toBeTruthy();
    first.unmount();render(<PersonalWelcome {...props} publishedIds={['a','b']}/>);
    await waitFor(()=>expect(welcome().getByText(/Welcome back/)).toBeTruthy());expect(news()).toBeNull();
  });
  it.each([['stale',{catalogueFresh:false}],['fallback',{catalogueFresh:false,readingKey:'Vayechi'}],['holiday',{catalogueFresh:false,holidayCollection:true}],['no publications',{publishedIds:[]}],['same-date override',{readingKey:'Vaera'}]])('suppresses additions for %s',async(_label,delta)=>{
    visited();render(<PersonalWelcome {...props} {...delta}/>);
    await waitFor(()=>expect(welcome().getByText(/Welcome back/)).toBeTruthy());
    expect(news()).toBeNull();
  });
  it('P27 part 4: last visit in an earlier week counts this week as new for its reading',async()=>{
    visited();render(<PersonalWelcome {...props} readingDate='2027-01-09' readingKey="Va'eira" publishedIds={['x','y','z']}/>);
    expect(await welcome().findByText("3 new publications for Va'eira since your last visit.")).toBeTruthy();
    expect(welcome().getByText(/Welcome back/)).toBeTruthy();
  });
  it('does not erase prior ids when an older response arrives',async()=>{
    localStorage.setItem(HISTORY_KEY,JSON.stringify(makeSnapshot(props.readingDate,props.readingKey,['a','b','c','d'])));
    render(<PersonalWelcome {...props} publishedIds={['a','b']}/>);
    await waitFor(()=>expect(welcome().getByText(/Welcome back/)).toBeTruthy());
    expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids).toEqual(['a','b','c','d']);expect(news()).toBeNull();
  });
  it('never replaces a newer week with older data',async()=>{
    const next=makeSnapshot('2027-01-09','Vaera',['z']);localStorage.setItem(HISTORY_KEY,JSON.stringify(next));
    render(<PersonalWelcome {...props}/>);await waitFor(()=>expect(welcome().getByText(/Welcome back/)).toBeTruthy());
    expect(readSnapshot(localStorage.getItem(HISTORY_KEY))).toEqual(next);expect(news()).toBeNull();
  });
  it('missing Web Locks keeps a friendly greeting and suppresses unverified counts',async()=>{
    visited();delete (navigator as any).locks;render(<PersonalWelcome {...props}/>);
    expect(await welcome().findByText(/Welcome back/)).toBeTruthy();expect(news()).toBeNull();
    expect(readSnapshot(localStorage.getItem(HISTORY_KEY))).toEqual(old);
  });
  it('denied lock and blocked localStorage remain nonfatal',async()=>{
    locks(()=>Promise.reject(new Error('denied')));vi.spyOn(Storage.prototype,'getItem').mockImplementation(()=>{throw Error('blocked');});
    render(<PersonalWelcome {...props}/>);await act(async()=>{});expect(welcome().getByText(/glad you're here/)).toBeTruthy();expect(news()).toBeNull();
  });
  it('failed storage write does not announce an exact count',async()=>{
    visited();vi.spyOn(Storage.prototype,'setItem').mockImplementation(()=>{throw Error('quota');});
    render(<PersonalWelcome {...props}/>);await act(async()=>{});expect(news()).toBeNull();
  });
  it('corrupt snapshot never fabricates a count',async()=>{
    localStorage.setItem(HISTORY_KEY,'{bad');render(<PersonalWelcome {...props}/>);
    await waitFor(()=>expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids).toEqual(props.publishedIds));expect(news()).toBeNull();
  });
  it('suppresses news when freshness is lost, then restores only when verified',async()=>{
    visited();const r=render(<PersonalWelcome {...props}/>);
    expect(await welcome().findByText('2 new publications since your last visit.')).toBeTruthy();
    r.rerender(<PersonalWelcome {...props} catalogueFresh={false}/>);expect(news()).toBeNull();
    r.rerender(<PersonalWelcome {...props}/>);expect(await welcome().findByText('2 new publications since your last visit.')).toBeTruthy();
  });
  it('serializes overlapping same-origin instances and never duplicates a new arrival across them',async()=>{
    visited();const r=render(<><PersonalWelcome {...props} publishedIds={['a','b']}/><PersonalWelcome {...props} publishedIds={['a','b','c']}/></>);
    await waitFor(()=>expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids).toEqual(['a','b','c']));
    expect(screen.getAllByText('1 new publication since your last visit.')).toHaveLength(2);
    expect(screen.queryByText('2 new publications since your last visit.')).toBeNull();r.unmount();
  });
  it('regression F2: a same-instant tab that wrote without our IDs is healed on its storage event',async()=>{
    // Reproduces the Chrome race (5 of 20 same-instant rounds): tab B read the history
    // before tab A's locked write was visible, so B stored only its own IDs.
    visited();render(<PersonalWelcome {...props}/>);
    await waitFor(()=>expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids).toEqual(['a','b','c']));
    const staleB=JSON.stringify(makeSnapshot(props.readingDate,props.readingKey,['a','d']));
    localStorage.setItem(HISTORY_KEY,staleB);
    act(()=>{window.dispatchEvent(new StorageEvent('storage',{key:HISTORY_KEY,newValue:staleB}));});
    await waitFor(()=>expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids.slice().sort()).toEqual(['a','b','c','d']));
  });
  it('regression F2: the delayed recheck heals lost IDs even without a storage event',async()=>{
    visited();render(<PersonalWelcome {...props}/>);
    await waitFor(()=>expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids).toEqual(['a','b','c']));
    localStorage.setItem(HISTORY_KEY,JSON.stringify(makeSnapshot(props.readingDate,props.readingKey,['a','d'])));
    await waitFor(()=>expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids.slice().sort()).toEqual(['a','b','c','d']),{timeout:2500});
  });
  it('regression F2: healing never overwrites a newer week and stops once the union is stored',async()=>{
    visited();render(<PersonalWelcome {...props}/>);
    await waitFor(()=>expect(readSnapshot(localStorage.getItem(HISTORY_KEY))?.ids).toEqual(['a','b','c']));
    const union=JSON.stringify(makeSnapshot(props.readingDate,props.readingKey,['a','b','c','d']));
    localStorage.setItem(HISTORY_KEY,union);
    const writes=vi.spyOn(Storage.prototype,'setItem');
    act(()=>{window.dispatchEvent(new StorageEvent('storage',{key:HISTORY_KEY,newValue:union}));});
    await new Promise(r=>setTimeout(r,50));
    expect(writes).not.toHaveBeenCalled();
    const newer=JSON.stringify(makeSnapshot('2027-01-09','Vaera',['x']));
    localStorage.setItem(HISTORY_KEY,newer);writes.mockClear();
    act(()=>{window.dispatchEvent(new StorageEvent('storage',{key:HISTORY_KEY,newValue:newer}));});
    await new Promise(r=>setTimeout(r,50));
    expect(writes).not.toHaveBeenCalled();
    expect(localStorage.getItem(HISTORY_KEY)).toBe(newer);
  });
  it('wrong device clock shows neutral date and welcome',async()=>{
    render(<PersonalWelcome {...props} referenceTime={t-16*60_000}/>);
    expect(welcome().getByText('Torah For The Table')).toBeTruthy();expect(welcome().getByText(/Welcome! We're glad/)).toBeTruthy();
  });
  it('holiday copy is collection-aware, including Yom Kippur',async()=>{
    const r=render(<PersonalWelcome {...props} catalogueFresh={false} holidayCollection/>);
    expect(welcome().getByText('Wishing you a meaningful Yom Tov.')).toBeTruthy();
    r.rerender(<PersonalWelcome {...props} catalogueFresh={false} holidayCollection yomKippur/>);
    expect(welcome().getByText('Wishing you a meaningful Yom Kippur.')).toBeTruthy();
  });
  it('F-03: the count line height is reserved from the server markup, and the count fills that slot without adding a block',async()=>{
    const markup=renderToString(<PersonalWelcome {...props} countPossible/>);
    expect(markup).toContain('data-welcome-count-slot');expect(markup).toContain('min-h-[1rem]');expect(markup).not.toContain('new publication');
    expect(renderToString(<PersonalWelcome {...props} countPossible holidayCollection/>)).not.toContain('data-welcome-count-slot');
    expect(renderToString(<PersonalWelcome {...props}/>)).not.toContain('data-welcome-count-slot');
    visited();
    const view=render(<PersonalWelcome {...props} countPossible/>);
    const region=screen.getByRole('region',{name:'Welcome'});
    const blocksBefore=region.children.length;
    await waitFor(()=>expect(news()).toBeTruthy());
    expect(region.children.length).toBe(blocksBefore);
    expect(news()!.parentElement!.hasAttribute('data-welcome-count-slot')).toBe(true);
    view.unmount();
  });
  it('SSR uses neutral markup and hydrates without mismatch or network',async()=>{
    const markup=renderToString(<PersonalWelcome {...props}/>);expect(markup).toContain('Torah For The Table');expect(markup).not.toContain('new publication');
    const host=document.createElement('div');host.innerHTML=markup;document.body.append(host);
    const onRecoverableError=vi.fn();let root:any;
    await act(async()=>{root=hydrateRoot(host,<PersonalWelcome {...props}/>,{onRecoverableError});});
    expect(onRecoverableError).not.toHaveBeenCalled();expect(host.textContent).toContain('Good morning!');
    await act(async()=>root.unmount());host.remove();
  });
});
