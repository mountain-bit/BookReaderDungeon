import type {
  VendorBlueprint,
  VendorOfferTemplateBlueprint,
} from '../../../game/core/blueprints/contentPackTypes';
import type {
  AbilityId,
  ArmorId,
  DomainId,
  DreamInventoryItem,
  DreamItemCategory,
  DreamItemId,
  FeatId,
  ShieldId,
  VendorOfferEffectKind,
  VendorOfferPayload,
  VendorPrice,
  WeaponId,
  WeaponSlotIndex,
} from '../../../game/core/shared/types';
import type { ContentEntryJson } from '../../api/types';
import {
  badge,
  btn,
  el,
  fieldRow,
  sectionCard,
  selectInput,
  type SelectOption,
} from '../../components/devDomHelpers';
import { renderVisualSpecPreviewCanvas } from '../../components/VisualSpecEditor';
import type { DevEditorModule, StudioContext } from '../../studio/moduleRegistry';
import {
  focusNumberInput,
  focusOptionalNumberInput,
  focusTextInput,
  focusTextareaInput,
  renderCustomHandlerNotice,
  renderRegistryWeightMapEditor,
  renderVisualAndTagsCards,
} from './BookshopContentEditors';

const EFFECT_KIND_OPTIONS: readonly SelectOption<VendorOfferEffectKind>[] = [
  { value: 'craft_weapon', label: 'Wykuj broń (craft_weapon)' },
  { value: 'craft_armor', label: 'Wykuj zbroję (craft_armor)' },
  { value: 'craft_shield', label: 'Wykuj tarczę (craft_shield)' },
  { value: 'upgrade_weapon', label: 'Ulepsz broń (upgrade_weapon)' },
  { value: 'upgrade_armor', label: 'Ulepsz zbroję (upgrade_armor)' },
  { value: 'upgrade_shield', label: 'Ulepsz tarczę (upgrade_shield)' },
  { value: 'enchant_weapon_domain', label: 'Zaklnij broń domeną (enchant_weapon_domain)' },
  { value: 'learn_ability', label: 'Naucz zdolności (learn_ability)' },
  { value: 'learn_feat', label: 'Naucz talentu (learn_feat)' },
  { value: 'restore_vitals', label: 'Odnów PŻ i Manę (restore_vitals)' },
  { value: 'buy_item', label: 'Kup surowiec (buy_item)' },
  { value: 'sell_item_for_essence', label: 'Sprzedaj surowiec za Esencję (sell_item_for_essence)' },
  { value: 'custom', label: 'Niestandardowy (custom)' },
];

const ITEM_CATEGORY_OPTIONS: readonly SelectOption<DreamItemCategory>[] = [
  { value: 'ore', label: 'Ruda (ore)' },
  { value: 'herb', label: 'Zioło (herb)' },
  { value: 'wood', label: 'Drewno (wood)' },
  { value: 'essence', label: 'Esencja (essence)' },
  { value: 'trophy', label: 'Trofeum (trophy)' },
  { value: 'relic', label: 'Relikt (relic)' },
];

const WEAPON_SLOT_OPTIONS: readonly SelectOption<'' | '0' | '1' | '2'>[] = [
  { value: '', label: 'Automatycznie (aktywny/wolny slot)' },
  { value: '0', label: 'Slot 1 (indeks 0)' },
  { value: '1', label: 'Slot 2 (indeks 1)' },
  { value: '2', label: 'Slot 3 (indeks 2)' },
];

function createDefaultOffer(
  index: number,
  ctx: StudioContext,
): VendorOfferTemplateBlueprint {
  const firstItemId = (ctx.store.getState().draftPack.registries.items[0]?.id ?? 'item:iron_ore') as DreamItemId;
  return {
    id: `offer_${index + 1}`,
    title: `Nowa oferta #${index + 1}`,
    description: 'Deklaratywna oferta handlarza NPC.',
    effectKind: 'buy_item',
    price: { dreamEssence: 10 },
    payload: { itemId: firstItemId, itemQuantity: 1 },
    scoreValue: 10,
  };
}

function createDefaultPayloadForEffect(
  effectKind: VendorOfferEffectKind,
  ctx: StudioContext,
): VendorOfferPayload {
  const regs = ctx.store.getState().draftPack.registries;
  switch (effectKind) {
    case 'craft_weapon':
      return { weaponId: (regs.weapons[0]?.id ?? 'weapon:iron_sword') as WeaponId };
    case 'craft_armor':
      return { armorId: (regs.armors[0]?.id ?? 'armor:briar_mail') as ArmorId };
    case 'craft_shield':
      return { shieldId: (regs.shields[0]?.id ?? 'shield:oak_buckler') as ShieldId };
    case 'upgrade_weapon':
    case 'upgrade_armor':
    case 'upgrade_shield':
      return { enhancementDelta: 1 };
    case 'enchant_weapon_domain':
      return {
        enchantDomainId: (regs.domains[0]?.id ?? 'domain:arcana') as DomainId,
        enhancementDelta: 1,
      };
    case 'learn_ability':
      return { abilityId: (regs.abilities[0]?.id ?? 'ability:whirlwind') as AbilityId };
    case 'learn_feat':
      return { featId: (regs.feats[0]?.id ?? 'feat:armored_juggernaut') as FeatId };
    case 'restore_vitals':
      return { healHpRatio: 0.5, restoreManaRatio: 0.6 };
    case 'buy_item':
      return {
        itemId: (regs.items[0]?.id ?? 'item:iron_ore') as DreamItemId,
        itemQuantity: 1,
      };
    case 'sell_item_for_essence':
      return { itemQuantity: 1 };
    case 'custom':
      return { customTag: 'custom_offer' };
  }
}

function renderOfferPriceEditor(
  focusPrefix: string,
  price: VendorPrice,
  ctx: StudioContext,
  onPriceChange: (next: VendorPrice, coalesceKey?: string) => void,
): HTMLElement {
  const items = price.items ?? [];
  const anyCategoryItems = price.anyCategoryItems ?? [];
  const defaultItemId = (ctx.store.getState().draftPack.registries.items[0]?.id ?? 'item:iron_ore') as DreamItemId;

  const itemsListEl = el('div', { className: 'dev-field-row' });
  if (items.length === 0) {
    itemsListEl.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak wymaganych konkretnych przedmiotów.' }));
  } else {
    items.forEach((req, idx) => {
      const updateItem = (nextReq: DreamInventoryItem, ck?: string) => {
        const nextItems = items.map((it, i) => (i === idx ? nextReq : it));
        onPriceChange({ ...price, items: nextItems }, ck);
      };
      itemsListEl.appendChild(
        el(
          'div',
          { className: 'dev-card', style: { padding: '6px 8px' } },
          el(
            'div',
            { className: 'dev-row-between' },
            badge(`Surowiec #${idx + 1}`, 'default'),
            btn(
              'Usuń',
              () => {
                const nextItems = items.filter((_, i) => i !== idx);
                onPriceChange({
                  ...price,
                  items: nextItems.length > 0 ? nextItems : undefined,
                });
              },
              { size: 'sm', variant: 'danger' },
            ),
          ),
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'items',
            value: req.itemId,
            allowEmpty: false,
            onChange: (nextId) => {
              if (!nextId) return;
              updateItem({ ...req, itemId: nextId as DreamItemId });
            },
          }),
          fieldRow(
            'Ilość',
            focusNumberInput(
              `${focusPrefix}.items.${idx}.qty`,
              req.quantity,
              (quantity) => updateItem({ ...req, quantity }, `${focusPrefix}.items.${idx}.qty`),
              { min: 1, step: 1, integer: true },
            ),
            { inline: true },
          ),
        ),
      );
    });
  }

  const catListEl = el('div', { className: 'dev-field-row' });
  if (anyCategoryItems.length === 0) {
    catListEl.appendChild(el('span', { className: 'dev-field-hint', text: 'Brak wymagań kategorii surowców.' }));
  } else {
    anyCategoryItems.forEach((catReq, idx) => {
      const updateCat = (
        nextCat: { readonly category: DreamItemCategory; readonly quantity: number },
        ck?: string,
      ) => {
        const nextCats = anyCategoryItems.map((c, i) => (i === idx ? nextCat : c));
        onPriceChange({ ...price, anyCategoryItems: nextCats }, ck);
      };
      catListEl.appendChild(
        el(
          'div',
          { className: 'dev-row' },
          el(
            'div',
            { style: { flex: '1', minWidth: '150px' } },
            selectInput(catReq.category, ITEM_CATEGORY_OPTIONS, (category) =>
              updateCat({ ...catReq, category }),
            ),
          ),
          el(
            'div',
            { style: { width: '90px' } },
            focusNumberInput(
              `${focusPrefix}.cats.${idx}.qty`,
              catReq.quantity,
              (quantity) => updateCat({ ...catReq, quantity }, `${focusPrefix}.cats.${idx}.qty`),
              { min: 1, step: 1, integer: true },
            ),
          ),
          btn(
            'Usuń',
            () => {
              const nextCats = anyCategoryItems.filter((_, i) => i !== idx);
              onPriceChange({
                ...price,
                anyCategoryItems: nextCats.length > 0 ? nextCats : undefined,
              });
            },
            { size: 'sm', variant: 'danger' },
          ),
        ),
      );
    });
  }

  return sectionCard(
    'Cena oferty (price)',
    null,
    fieldRow(
      'Esencja Snu (dreamEssence)',
      focusOptionalNumberInput(
        `${focusPrefix}.dreamEssence`,
        price.dreamEssence,
        (dreamEssence) => onPriceChange({ ...price, dreamEssence }, `${focusPrefix}.dreamEssence`),
        { min: 0, step: 1, integer: true, placeholder: 'brak / auto dla buy_item' },
      ),
      { inline: true },
    ),
    fieldRow(
      'Konkretne przedmioty (price.items)',
      el(
        'div',
        { className: 'dev-field-row' },
        itemsListEl,
        btn(
          '+ Dodaj przedmiot ceny',
          () =>
            onPriceChange({
              ...price,
              items: [...items, { itemId: defaultItemId, quantity: 1 }],
            }),
          { size: 'sm', variant: 'primary' },
        ),
      ),
    ),
    fieldRow(
      'Dowolne przedmioty kategorii (price.anyCategoryItems)',
      el(
        'div',
        { className: 'dev-field-row' },
        catListEl,
        btn(
          '+ Dodaj kategorię surowca',
          () =>
            onPriceChange({
              ...price,
              anyCategoryItems: [...anyCategoryItems, { category: 'ore', quantity: 1 }],
            }),
          { size: 'sm', variant: 'primary' },
        ),
      ),
    ),
  );
}

function renderOfferPayloadEditor(
  focusPrefix: string,
  effectKind: VendorOfferEffectKind,
  payload: VendorOfferPayload,
  ctx: StudioContext,
  onPayloadChange: (next: VendorOfferPayload, coalesceKey?: string) => void,
): HTMLElement {
  const patchPayload = (partial: Partial<VendorOfferPayload>, coalesceKey?: string) => {
    const merged: Record<string, unknown> = { ...payload, ...partial };
    for (const k of Object.keys(merged)) {
      if (merged[k] === undefined) delete merged[k];
    }
    onPayloadChange(merged as unknown as VendorOfferPayload, coalesceKey);
  };

  const slotSelect = (): HTMLElement =>
    fieldRow(
      'Docelowy slot broni (targetWeaponSlot)',
      selectInput(
        payload.targetWeaponSlot !== undefined ? (String(payload.targetWeaponSlot) as '0' | '1' | '2') : '',
        WEAPON_SLOT_OPTIONS,
        (val) => {
          const slot = val === '' ? undefined : (Number(val) as WeaponSlotIndex);
          patchPayload({ targetWeaponSlot: slot });
        },
      ),
      { inline: true },
    );

  const card = sectionCard('Ładunek efektu (payload)', badge(effectKind, 'accent'));

  if (effectKind === 'craft_weapon') {
    card.append(
      fieldRow(
        'Broń do wykucia (weaponId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'weapons',
          value: payload.weaponId,
          allowEmpty: false,
          onChange: (nextId) => patchPayload({ weaponId: nextId as WeaponId | undefined }),
        }),
      ),
      fieldRow(
        'Opcjonalne zaklęcie domeną (enchantDomainId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'domains',
          value: payload.enchantDomainId,
          allowEmpty: true,
          onChange: (nextId) => patchPayload({ enchantDomainId: nextId as DomainId | undefined }),
        }),
      ),
      slotSelect(),
    );
    return card;
  }

  if (effectKind === 'craft_armor') {
    card.appendChild(
      fieldRow(
        'Zbroja do wykucia (armorId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'armors',
          value: payload.armorId,
          allowEmpty: false,
          onChange: (nextId) => patchPayload({ armorId: nextId as ArmorId | undefined }),
        }),
      ),
    );
    return card;
  }

  if (effectKind === 'craft_shield') {
    card.appendChild(
      fieldRow(
        'Tarcza do wykucia (shieldId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'shields',
          value: payload.shieldId,
          allowEmpty: false,
          onChange: (nextId) => patchPayload({ shieldId: nextId as ShieldId | undefined }),
        }),
      ),
    );
    return card;
  }

  if (effectKind === 'upgrade_weapon' || effectKind === 'upgrade_armor' || effectKind === 'upgrade_shield') {
    card.appendChild(
      fieldRow(
        'Poziomy ulepszenia (+enhancementDelta)',
        focusNumberInput(
          `${focusPrefix}.enhancementDelta`,
          payload.enhancementDelta ?? 1,
          (enhancementDelta) =>
            patchPayload({ enhancementDelta }, `${focusPrefix}.enhancementDelta`),
          { min: 1, max: 10, step: 1, integer: true },
        ),
        { inline: true },
      ),
    );
    if (effectKind === 'upgrade_weapon') {
      card.appendChild(slotSelect());
    }
    return card;
  }

  if (effectKind === 'enchant_weapon_domain') {
    card.append(
      fieldRow(
        'Domena zaklęcia (enchantDomainId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'domains',
          value: payload.enchantDomainId,
          allowEmpty: true,
          emptyLabel: '— domena aktualnego węzła —',
          onChange: (nextId) => patchPayload({ enchantDomainId: nextId as DomainId | undefined }),
        }),
      ),
      fieldRow(
        'Bonus ulepszenia (+enhancementDelta)',
        focusOptionalNumberInput(
          `${focusPrefix}.enhancementDelta`,
          payload.enhancementDelta,
          (enhancementDelta) =>
            patchPayload({ enhancementDelta }, `${focusPrefix}.enhancementDelta`),
          { min: 0, max: 10, step: 1, integer: true, placeholder: '1' },
        ),
        { inline: true },
      ),
      slotSelect(),
    );
    return card;
  }

  if (effectKind === 'learn_ability') {
    card.appendChild(
      fieldRow(
        'Zdolność (abilityId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'abilities',
          value: payload.abilityId,
          allowEmpty: false,
          onChange: (nextId) => patchPayload({ abilityId: nextId as AbilityId | undefined }),
        }),
      ),
    );
    return card;
  }

  if (effectKind === 'learn_feat') {
    card.appendChild(
      fieldRow(
        'Talent (featId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'feats',
          value: payload.featId,
          allowEmpty: false,
          onChange: (nextId) => patchPayload({ featId: nextId as FeatId | undefined }),
        }),
      ),
    );
    return card;
  }

  if (effectKind === 'restore_vitals') {
    card.appendChild(
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Odnowienie PŻ (healHpRatio 0..1)',
          focusOptionalNumberInput(
            `${focusPrefix}.healHpRatio`,
            payload.healHpRatio,
            (healHpRatio) => patchPayload({ healHpRatio }, `${focusPrefix}.healHpRatio`),
            { min: 0, max: 1, step: 0.05, placeholder: 'domyślne z balansu' },
          ),
        ),
        fieldRow(
          'Odnowienie Many (restoreManaRatio 0..1)',
          focusOptionalNumberInput(
            `${focusPrefix}.restoreManaRatio`,
            payload.restoreManaRatio,
            (restoreManaRatio) =>
              patchPayload({ restoreManaRatio }, `${focusPrefix}.restoreManaRatio`),
            { min: 0, max: 1, step: 0.05, placeholder: 'domyślne z balansu' },
          ),
        ),
      ),
    );
    return card;
  }

  if (effectKind === 'buy_item') {
    card.append(
      fieldRow(
        'Przedmiot do kupienia (itemId)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'items',
          value: payload.itemId,
          allowEmpty: false,
          onChange: (nextId) => patchPayload({ itemId: nextId as DreamItemId | undefined }),
        }),
      ),
      fieldRow(
        'Ilość (itemQuantity)',
        focusOptionalNumberInput(
          `${focusPrefix}.itemQuantity`,
          payload.itemQuantity,
          (itemQuantity) => patchPayload({ itemQuantity }, `${focusPrefix}.itemQuantity`),
          { min: 1, step: 1, integer: true, placeholder: '1' },
        ),
        { inline: true },
      ),
    );
    return card;
  }

  if (effectKind === 'sell_item_for_essence') {
    card.append(
      fieldRow(
        'Preferowany przedmiot (itemId, opcj.)',
        ctx.renderIdPicker({
          mode: 'single',
          registryKey: 'items',
          value: payload.itemId,
          allowEmpty: true,
          emptyLabel: '— pierwszy dostępny z plecaka —',
          onChange: (nextId) => patchPayload({ itemId: nextId as DreamItemId | undefined }),
        }),
      ),
      el(
        'div',
        { className: 'dev-grid-2' },
        fieldRow(
          'Ilość (itemQuantity)',
          focusOptionalNumberInput(
            `${focusPrefix}.itemQuantity`,
            payload.itemQuantity,
            (itemQuantity) => patchPayload({ itemQuantity }, `${focusPrefix}.itemQuantity`),
            { min: 1, step: 1, integer: true, placeholder: '1' },
          ),
        ),
        fieldRow(
          'Nadpisanie zysku Esencji (essenceGained)',
          focusOptionalNumberInput(
            `${focusPrefix}.essenceGained`,
            payload.essenceGained,
            (essenceGained) => patchPayload({ essenceGained }, `${focusPrefix}.essenceGained`),
            { min: 1, step: 1, integer: true, placeholder: 'auto z tradeValue' },
          ),
        ),
      ),
    );
    return card;
  }

  card.appendChild(
    fieldRow(
      'Tag niestandardowy (customTag)',
      focusTextInput(
        `${focusPrefix}.customTag`,
        payload.customTag ?? '',
        (val) =>
          patchPayload(
            { customTag: val.trim().length > 0 ? val.trim() : undefined },
            `${focusPrefix}.customTag`,
          ),
        { mono: true, placeholder: 'np. special_trade' },
      ),
      { inline: true },
    ),
  );
  return card;
}

function renderOfferCard(
  vendorId: string,
  offer: VendorOfferTemplateBlueprint,
  index: number,
  total: number,
  ctx: StudioContext,
  onUpdate: (next: VendorOfferTemplateBlueprint, coalesceKey?: string) => void,
  onMove: (delta: -1 | 1) => void,
  onRemove: () => void,
): HTMLElement {
  const focusPrefix = `${vendorId}.offers.${index}`;
  const patchOffer = (partial: Partial<VendorOfferTemplateBlueprint>, coalesceKey?: string) => {
    const merged: Record<string, unknown> = { ...offer, ...partial };
    for (const k of Object.keys(merged)) {
      if (merged[k] === undefined) delete merged[k];
    }
    onUpdate(merged as unknown as VendorOfferTemplateBlueprint, coalesceKey);
  };

  const actions = el(
    'div',
    { className: 'dev-row' },
    btn('↑', () => onMove(-1), { size: 'sm', disabled: index === 0, title: 'Przesuń w górę' }),
    btn('↓', () => onMove(1), { size: 'sm', disabled: index >= total - 1, title: 'Przesuń w dół' }),
    btn('Usuń', onRemove, { size: 'sm', variant: 'danger' }),
  );

  return sectionCard(
    `Oferta #${index + 1}: ${offer.title || offer.id}`,
    actions,
    el(
      'div',
      { className: 'dev-grid-2' },
      fieldRow(
        'ID oferty (id)',
        focusTextInput(
          `${focusPrefix}.id`,
          offer.id,
          (id) => patchOffer({ id }, `${focusPrefix}.id`),
          { mono: true },
        ),
      ),
      fieldRow(
        'Typ efektu (effectKind)',
        selectInput(offer.effectKind, EFFECT_KIND_OPTIONS, (effectKind) =>
          patchOffer({
            effectKind,
            payload: createDefaultPayloadForEffect(effectKind, ctx),
          }),
        ),
      ),
    ),
    fieldRow(
      'Tytuł oferty (title)',
      focusTextInput(
        `${focusPrefix}.title`,
        offer.title,
        (title) => patchOffer({ title }, `${focusPrefix}.title`),
      ),
      { inline: true },
    ),
    fieldRow(
      'Opis oferty (description)',
      focusTextareaInput(
        `${focusPrefix}.description`,
        offer.description,
        (description) => patchOffer({ description }, `${focusPrefix}.description`),
        { rows: 2 },
      ),
    ),
    el(
      'div',
      { className: 'dev-grid-3' },
      fieldRow(
        'Punktacja snu (scoreValue)',
        focusOptionalNumberInput(
          `${focusPrefix}.scoreValue`,
          offer.scoreValue,
          (scoreValue) => patchOffer({ scoreValue }, `${focusPrefix}.scoreValue`),
          { min: 0, step: 1, integer: true, placeholder: '10' },
        ),
      ),
      fieldRow(
        'Min trudność (minDifficulty)',
        focusOptionalNumberInput(
          `${focusPrefix}.minDifficulty`,
          offer.minDifficulty,
          (minDifficulty) => patchOffer({ minDifficulty }, `${focusPrefix}.minDifficulty`),
          { min: 1, step: 1, integer: true, placeholder: 'bez limitu' },
        ),
      ),
      fieldRow(
        'Max trudność (maxDifficulty)',
        focusOptionalNumberInput(
          `${focusPrefix}.maxDifficulty`,
          offer.maxDifficulty,
          (maxDifficulty) => patchOffer({ maxDifficulty }, `${focusPrefix}.maxDifficulty`),
          { min: 1, step: 1, integer: true, placeholder: 'bez limitu' },
        ),
      ),
    ),
    renderOfferPriceEditor(focusPrefix, offer.price ?? {}, ctx, (price, ck) =>
      patchOffer({ price }, ck),
    ),
    renderOfferPayloadEditor(
      focusPrefix,
      offer.effectKind,
      offer.payload ?? {},
      ctx,
      (payload, ck) => patchOffer({ payload }, ck),
    ),
    fieldRow(
      'Powinowactwo domenowe telemetrii (domainAffinity)',
      renderRegistryWeightMapEditor({
        focusPrefix: `${focusPrefix}.domainAffinity`,
        registryKey: 'domains',
        ctx,
        map: offer.domainAffinity,
        defaultWeight: 6,
        step: 1,
        min: 0,
        emptyLabel: 'Brak punktów domenowych za tę ofertę.',
        onChange: (next, ck) =>
          patchOffer({ domainAffinity: next as Partial<Record<DomainId, number>> | undefined }, ck),
      }),
    ),
  );
}

/**
 * Edytor handlarzy NPC w obozie snu (`vendors`).
 */
export const vendorEditor: DevEditorModule<'vendors'> = {
  registryKey: 'vendors',
  title: 'Handlarze NPC',
  createDefaultEntry(id) {
    const bp: VendorBlueprint = {
      id: id as VendorBlueprint['id'],
      name: 'Nowy Handlarz',
      title: 'Wędrowny Rzemieślnik',
      description: 'Handlarz spotykany w obozie pomiędzy arenami snu.',
      portraitKey: 'vendor_default',
      greeting: 'Witaj w obozie snu — zobacz co mam w ofercie.',
      primaryDomainId: 'domain:metallurgy',
      offers: [],
      visual: { shape: 'npc', primaryColor: 0x38bdf8, glyph: 'NPC' },
      tags: ['vendor'],
    };
    return bp as unknown as ContentEntryJson;
  },
  renderForm(container, entry, ctx, onChange) {
    const bp = entry as unknown as VendorBlueprint;
    const patch = (partial: Partial<VendorBlueprint>, coalesceKey?: string) => {
      onChange({ ...bp, ...partial } as unknown as ContentEntryJson, { coalesceKey });
    };

    container.appendChild(
      sectionCard(
        'Tożsamość i dialog handlarza',
        badge(bp.id, 'accent'),
        fieldRow(
          'Nazwa (name)',
          focusTextInput(`${bp.id}.name`, bp.name ?? '', (name) => patch({ name }, `${bp.id}.name`)),
          { inline: true },
        ),
        fieldRow(
          'Tytuł / profesja (title)',
          focusTextInput(`${bp.id}.title`, bp.title ?? '', (title) => patch({ title }, `${bp.id}.title`)),
          { inline: true },
        ),
        fieldRow(
          'Klucz portretu (portraitKey)',
          focusTextInput(
            `${bp.id}.portraitKey`,
            bp.portraitKey ?? '',
            (portraitKey) => patch({ portraitKey }, `${bp.id}.portraitKey`),
            { mono: true },
          ),
          { inline: true },
        ),
        fieldRow(
          'Główna domena (primaryDomainId)',
          ctx.renderIdPicker({
            mode: 'single',
            registryKey: 'domains',
            value: bp.primaryDomainId,
            allowEmpty: false,
            onChange: (nextId) => {
              if (nextId) patch({ primaryDomainId: nextId as DomainId });
            },
          }),
        ),
        fieldRow(
          'Opis (description)',
          focusTextareaInput(
            `${bp.id}.description`,
            bp.description ?? '',
            (description) => patch({ description }, `${bp.id}.description`),
            { rows: 2 },
          ),
        ),
        fieldRow(
          'Powitanie (greeting)',
          focusTextareaInput(
            `${bp.id}.greeting`,
            bp.greeting ?? '',
            (greeting) => patch({ greeting }, `${bp.id}.greeting`),
            { rows: 2 },
          ),
        ),
      ),
    );

    const offers = bp.offers ?? [];
    const offersCard = sectionCard(
      `Deklaratywne oferty handlarza (${offers.length})`,
      btn(
        '+ Dodaj ofertę',
        () => {
          const next = [...offers, createDefaultOffer(offers.length, ctx)];
          patch({ offers: next });
        },
        { size: 'sm', variant: 'primary' },
      ),
    );

    if (bp.customHandlerId) {
      offersCard.appendChild(
        el('div', {
          className: 'dev-field-hint',
          text: `Uwaga: aktywny customHandlerId ("${bp.customHandlerId}") nadpisuje listę deklaratywnych ofert, jeśli handler istnieje w kodzie gry. Wyczyść customHandlerId poniżej, aby używać wyłącznie ofert deklaratywnych.`,
        }),
      );
    }

    if (offers.length === 0) {
      offersCard.appendChild(
        el('div', {
          className: 'dev-empty-state',
          text: 'Brak deklaratywnych ofert — kliknij "+ Dodaj ofertę", aby skonfigurować asortyment w JSON.',
        }),
      );
    } else {
      offers.forEach((offer, idx) => {
        offersCard.appendChild(
          renderOfferCard(
            bp.id,
            offer,
            idx,
            offers.length,
            ctx,
            (nextOffer, ck) => {
              const nextOffers = offers.map((o, i) => (i === idx ? nextOffer : o));
              patch({ offers: nextOffers }, ck);
            },
            (delta) => {
              const targetIdx = idx + delta;
              if (targetIdx < 0 || targetIdx >= offers.length) return;
              const copy = [...offers];
              const a = copy[idx];
              const b = copy[targetIdx];
              if (!a || !b) return;
              copy[idx] = b;
              copy[targetIdx] = a;
              patch({ offers: copy });
            },
            () => {
              patch({ offers: offers.filter((_, i) => i !== idx) });
            },
          ),
        );
      });
    }
    container.appendChild(offersCard);

    container.appendChild(
      renderCustomHandlerNotice(
        bp.customHandlerId,
        `${bp.id}.customHandlerId`,
        (customHandlerId) => patch({ customHandlerId }, `${bp.id}.customHandlerId`),
        'Jeśli wskazany handler istnieje w handlers.vendors, przejmuje generowanie i realizację ofert.',
      ),
    );

    for (const card of renderVisualAndTagsCards(
      bp.id,
      bp.visual,
      bp.tags,
      { shape: 'npc', primaryColor: 0x38bdf8, glyph: 'NPC' },
      ctx,
      (visual, ck) => patch({ visual }, ck),
      (tags) => patch({ tags }),
    )) {
      container.appendChild(card);
    }
  },
  renderPreview(container, entry) {
    const bp = entry as unknown as VendorBlueprint;
    const offersCount = bp.offers?.length ?? 0;
    const card = sectionCard(
      'Podgląd handlarza',
      bp.customHandlerId ? badge('Custom Handler', 'warn') : badge(`${offersCount} ofert`, 'accent'),
    );
    if (bp.visual) {
      card.appendChild(
        el('div', { className: 'dev-canvas-stage' }, renderVisualSpecPreviewCanvas(bp.visual, 80)),
      );
    }
    card.append(
      el('div', { style: { fontWeight: '700' }, text: `${bp.name} — ${bp.title}` }),
      el('div', { className: 'dev-field-hint', text: `„${bp.greeting}”` }),
      el('div', { className: 'dev-field-hint', text: `Domena: ${bp.primaryDomainId}` }),
    );
    container.appendChild(card);
  },
};

export { vendorEditor as VendorEditor };
