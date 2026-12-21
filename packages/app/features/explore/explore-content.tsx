'use client';
// Explore — mirrors the liquid-glass template (title, search, category pills,
// featured rail, resource grid) on kit tokens with Legend Motion staggers.
import { Heart, Eye } from '@acme/app/components/icons';
import { Section, View, Span as TWText, ScrollView, Pressable, Heading, Text } from '@acme/ui/html';
import { PressScale, FadeIn, ScaleIn } from '../../components';
import { SearchBar } from '@nyc-tron/ui/components/forms/SearchBar';
import { WELL, INK } from '../home/home.data';
import { useRouter } from 'solito/navigation';
import { useAppSession } from '../../providers/session';
import { CATEGORIES, FEATURED, CARDS, useExplore } from './explore.store';

export function ExploreContent() {
  const { query, category, setQuery, setCategory } = useExplore();
  const router = useRouter();
  const { activeContext, status } = useAppSession();
  const showScience = status !== 'loading' && activeContext.kind === 'learner';
  const visible = CARDS.filter(
    (card) =>
      (category === 'All' || card.category === category) &&
      (!query || card.title.toLowerCase().includes(query.toLowerCase())),
  );

  return (
    <View className="gap-group md:gap-10 lg:gap-12">
      <FadeIn>
        <Section className="gap-1">
          <Heading level={1} size="display-sm">Explore</Heading>
          <Text tone="muted">Discover templates and resources.</Text>
        </Section>
      </FadeIn>

      <FadeIn delay={60}>
        <SearchBar value={query} onChangeText={setQuery} label="Search resources" placeholder="Search resources…" />
      </FadeIn>

      {/* Category pills */}
      <FadeIn delay={100}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="flex-row gap-element">
          {CATEGORIES.map((cat) => {
            const active = category === cat.label;
            return (
              <Pressable
                key={cat.label}
                role="tab"
                aria-label={cat.label}
                onPress={() => setCategory(cat.label)}
                className={`flex-row items-center gap-1.5 rounded-md border-2 px-4 py-2 transition-colors duration-fast ${
                  active
                    ? 'border-primary bg-primary'
                    : 'border-border bg-surface-raised hover:bg-surface-sunken'
                }`}
              >
                <cat.icon size={14} className={active ? 'text-on-primary' : 'text-text-muted'} />
                <TWText className={`text-sm font-medium ${active ? 'text-on-primary' : 'text-text-muted'}`}>
                  {cat.label}
                </TWText>
              </Pressable>
            );
          })}
        </ScrollView>
      </FadeIn>

      {/* A real multi-subject lab, with a separate advanced molecular engine. */}
      {showScience ? (
        <FadeIn delay={120}>
          <Section className="gap-element">
            <Text variant="label" tone="muted">Science lab</Text>
            <PressScale
              className="w-full gap-element rounded-card border-2 border-border bg-surface-raised p-5 shadow-card"
              aria-label="Open Moyo Science Lab"
              onPress={() => router.push('/science-lab')}
            >
              <TWText className="text-base font-semibold text-text">
                Moyo Science Lab · Explore four sciences
              </TWText>
              <Text tone="muted">Hands-on chemistry, biology, physics and Earth science experiments. Predict, observe and explain.</Text>
              <Text variant="label">Open Science Lab →</Text>
            </PressScale>
          </Section>
        </FadeIn>
      ) : null}

      {/* Featured rail */}
      <FadeIn delay={140}>
        <Section className="gap-stack">
          <Text variant="label" tone="muted">Featured</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="flex-row gap-stack pb-1.5 pr-1.5">
            {FEATURED.map((item, i) => (
              <ScaleIn key={item.title} delay={160 + i * 60}>
                <PressScale
                  className={`w-48 gap-section overflow-hidden rounded-card p-5 shadow-card ${item.bg}`}
                  outerClassName="self-start"
                >
                  <View aria-hidden className="absolute -right-6 -top-8 h-24 w-24 rounded-full bg-ink-50/10" />
                  <item.icon size={26} className="text-ink-50" />
                  <View className="gap-0.5">
                    <TWText className="text-base font-bold text-ink-50">{item.title}</TWText>
                    <TWText className="text-xs text-ink-50/80">{item.subtitle}</TWText>
                  </View>
                </PressScale>
              </ScaleIn>
            ))}
          </ScrollView>
        </Section>
      </FadeIn>

      {/* Resource grid */}
      <Section className="gap-stack">
        <Text variant="label" tone="muted">Resources</Text>
        <View className="flex-row flex-wrap gap-stack">
          {visible.map((card, i) => (
            <FadeIn key={card.title} delay={200 + i * 50} className="min-w-40 flex-1 basis-[45%]">
              <PressScale
                className="w-full gap-stack rounded-card border-2 border-border bg-surface-raised p-4 shadow-card"
                outerClassName="w-full"
              >
                <View className="flex-row items-start justify-between">
                  <View className={`h-10 w-10 items-center justify-center rounded-xl ${WELL[card.tone]}`}>
                    <card.icon size={20} className={INK[card.tone]} />
                  </View>
                  <View className="rounded-sm bg-surface-sunken px-2.5 py-1">
                    <TWText className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                      {card.tag}
                    </TWText>
                  </View>
                </View>
                <TWText className="text-base font-semibold text-text">{card.title}</TWText>
                <View className="flex-row items-center gap-4">
                  <View className="flex-row items-center gap-1">
                    <Heart size={13} className="text-text-muted" />
                    <Text variant="caption" tone="muted">{card.likes}</Text>
                  </View>
                  <View className="flex-row items-center gap-1">
                    <Eye size={13} className="text-text-muted" />
                    <Text variant="caption" tone="muted">{card.views}</Text>
                  </View>
                </View>
              </PressScale>
            </FadeIn>
          ))}
        </View>
      </Section>
    </View>
  );
}
