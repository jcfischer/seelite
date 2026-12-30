# Node #1458. Supplying a hull over several visits

The Shipyard tab can start an empty project for an unlocked, purchasable
hull. This is available only under the internal manufacture switch. Normal
play keeps the existing purchase path. There is no URL setting and no public
activation before #1428.

## Defaults

The commander can start a project without owning material or having enough
credits to buy the hull. Starting, depositing and cancelling all use the
same station commit as #1455. One project belongs to a particular galaxy
and yard. Starting a project reserves neither station stock nor a price.

The bill shows the hull requirement, deposited tonnes, eligible whole tonnes
aboard, outstanding requirement and current public stock. The pilot chooses a
commodity and confirms either one tonne or the largest delivery that fits
both the hold and the outstanding bill. The bill counts only reserved material
toward completion. The purchase quote can also credit cargo still aboard.

The optional wholeTonnes marker distinguishes an explicit project from the
existing direct deposit shortcut and its native fractional shares. An empty
marked project survives a save. Cancelling it leaves nothing to reclaim.
Older projects retain their original quantity and cost handling. A shortcut
cannot add to a marked project. Its deposit buttons carry the galaxy, yard,
hull, good and previous reservation, so the same press cannot add material
again after the first commit. The station recalculates the owned share from
the commander's account. Claimed cargo, sealed survivors and job items
remain separate from those shares. Selling claimed cargo to a fence marks
it stolen when it leaves custody. It never enters the owned balance.

## How to check

Run `bun test tests/yard-deposit.test.ts`. The first failing test saw only
the old information line on an empty ship. At seed 47, the courier carries
20 t toward a miner's 22 t Alloys requirement. A return with 4 t can reserve
only 2 t. The second yard has no claim on the original deposit.

After probe selection, run `npm run probe:one -- shipyard`. The probe uses
the shipyard scenario's seed, chooses two generated yards within a round
trip, and starts a courier with 3.5 t of owned Alloys. It clicks the real
buttons, reloads after depositing 1 t, visits the other yard and returns to
deposit 2 t. The fractional remainder must stay aboard.
