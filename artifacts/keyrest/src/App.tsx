import { Route, Switch, Router as WouterRouter } from 'wouter';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Shell } from '@/components/layout/Shell';
import { ReferralPrompt } from '@/components/ReferralPrompt';
import { RegistrationGuard } from '@/components/RegistrationGuard';

import Home from '@/pages/home';
import Profile from '@/pages/profile';
import PlayerProfile from '@/pages/player';
import Tournament from '@/pages/tournament';
import Pass from '@/pages/pass';
import Match from '@/pages/match';
import Top from '@/pages/top';
import Chat from '@/pages/chat';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: false,
      refetchOnWindowFocus: false,
    },
  },
});

function NotFound() {
  return (
    <div className="min-h-[80vh] flex flex-col items-center justify-center text-center px-4">
      <div className="text-6xl font-black text-primary font-display mb-4">404</div>
      <h2 className="text-2xl font-bold mb-2">Страница не найдена</h2>
      <p className="text-muted-foreground max-w-md mb-8">
        Кажется, вы заблудились. Запрашиваемая страница не существует или была удалена.
      </p>
      <a href="/" className="inline-flex items-center justify-center whitespace-nowrap rounded-xl font-semibold transition-all h-12 px-8 bg-primary text-primary-foreground hover:bg-primary/90 font-display uppercase">
        Вернуться на главную
      </a>
    </div>
  );
}

function Router() {
  return (
    <Shell>
      <ReferralPrompt />
      <RegistrationGuard>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/profile" component={Profile} />
          <Route path="/player/:id" component={PlayerProfile} />
          <Route path="/tournament/:id" component={Tournament} />
          <Route path="/pass" component={Pass} />
          <Route path="/match/:id" component={Match} />
          <Route path="/top" component={Top} />
          <Route path="/chat" component={Chat} />
          <Route component={NotFound} />
        </Switch>
      </RegistrationGuard>
    </Shell>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <WouterRouter base={import.meta.env.BASE_URL.replace(/\/$/, '')}>
          <Router />
        </WouterRouter>
        <Toaster />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;