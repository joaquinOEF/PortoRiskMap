import React, { useState, useRef, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Separator } from '@/components/ui/separator';
import { MessageCircle, Send, Bot, User, AlertCircle, MapPin } from 'lucide-react';
import { useAppContext } from '@/contexts/AppContext';
import { apiRequest } from '@/lib/queryClient';
import { useToast } from '@/hooks/use-toast';

interface ChatMessage {
  id: string;
  type: 'user' | 'bot';
  content: string;
  timestamp: Date;
  action?: {
    action: 'highlight' | 'zoom' | 'summarise';
    layer: string;
    ids: number[];
    summary?: string;
    coordinates?: Array<{lat: number, lng: number, name: string}>;
    features?: Array<{ id: string; name: string; type?: string; layer: string; lat: number; lng: number; floodRisk?: string | null; landslideRisk?: string | null }>;
    hazardFocus?: { hazard: 'flood' | 'landslide'; level: 'high' | 'medium' | 'all' };
    focusFeatureId?: string;
  };
}

interface AIChatBoxProps {
  map: L.Map | null;
  onMapAction?: (action: ChatMessage['action']) => void;
}

const EXAMPLE_PROMPTS = [
  'Schools in high flood risk',
  'Hospitals near landslide areas',
  'Highest-risk areas',
];

const AIChatBox: React.FC<AIChatBoxProps> = ({ map, onMapAction }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputValue, setInputValue] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isInitialized, setIsInitialized] = useState(false);
  const { state } = useAppContext();
  const { toast } = useToast();
  const messagesEndRef = useRef<HTMLDivElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  // Initialize chat with welcome message
  useEffect(() => {
    if (!isInitialized) {
      setMessages([{
        id: '1',
        type: 'bot',
        content: 'Hello! I\'m your AI assistant for Porto Alegre risk analysis. Ask me questions like:\n\n• "Which schools are in high flood risk zones?"\n• "Show me hospitals near landslide areas"\n• "What\'s the risk level in Vila Morro da Cruz?"',
        timestamp: new Date()
      }]);
      setIsInitialized(true);
    }
  }, [isInitialized]);

  const getCurrentBBox = (): [number, number, number, number] | undefined => {
    if (!map) return undefined;
    
    const bounds = map.getBounds();
    return [
      bounds.getWest(),
      bounds.getSouth(), 
      bounds.getEast(),
      bounds.getNorth()
    ];
  };

  const handleSendMessage = async (textArg?: string) => {
    const text = (textArg ?? inputValue).trim();
    if (!text || isLoading) return;

    const userMessage: ChatMessage = {
      id: Date.now().toString(),
      type: 'user',
      content: text,
      timestamp: new Date()
    };

    setMessages(prev => [...prev, userMessage]);
    setInputValue('');
    setIsLoading(true);

    try {
      const bbox = getCurrentBBox();

      const response = await fetch('/api/chat/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: text,
          bbox
        })
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const data = await response.json();

      const botMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        type: 'bot',
        content: data.summary || 'I found some relevant information on the map.',
        timestamp: new Date(),
        action: data
      };

      setMessages(prev => [...prev, botMessage]);

      // Execute map action
      if (onMapAction && data) {
        onMapAction(data);
      }

    } catch (error) {
      console.error('Chat error:', error);
      
      const errorMessage: ChatMessage = {
        id: (Date.now() + 1).toString(),
        type: 'bot',
        content: 'Sorry, I encountered an error processing your request. Please try again.',
        timestamp: new Date()
      };

      setMessages(prev => [...prev, errorMessage]);
      
      toast({
        title: "Chat Error",
        description: "Failed to process your query. Please try again.",
        variant: "destructive"
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  const formatTime = (date: Date) => {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  const handleMapActionClick = (action: ChatMessage['action']) => {
    if (!action || !onMapAction) return;
    
    console.log('🖱️ Map action clicked:', action);
    // Re-execute the map action
    onMapAction(action);
  };

  const riskChip = (label: string, level?: string | null) => {
    if (!level) return null;
    const cls = level === 'high' ? 'bg-red-100 text-red-700'
      : level === 'medium' ? 'bg-amber-100 text-amber-700'
      : 'bg-gray-100 text-gray-600';
    return (
      <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${cls}`}>
        {label} {level.charAt(0).toUpperCase() + level.slice(1)}
      </span>
    );
  };

  const renderAction = (action: ChatMessage['action']) => {
    if (!action) return null;
    const features = action.features ?? [];
    if (features.length === 0) return null;

    return (
      <div className="mt-2 space-y-1">
        <button
          className="flex items-center gap-1.5 text-xs text-blue-700 hover:text-blue-900"
          onClick={() => handleMapActionClick(action)}
        >
          <MapPin className="w-3.5 h-3.5" />
          <span className="font-medium">Show all {features.length} on map</span>
        </button>
        <div className="space-y-1">
          {features.slice(0, 8).map((f, i) => (
            <button
              key={f.id}
              className="w-full text-left p-1.5 rounded-md border border-gray-200 bg-white hover:border-blue-300 hover:bg-blue-50 transition-colors flex items-start gap-2"
              onClick={() => onMapAction?.({ ...action, focusFeatureId: f.id })}
              title="Zoom to this facility"
            >
              <span className="text-[10px] font-semibold text-gray-400 mt-0.5 w-4 text-right flex-shrink-0">{i + 1}</span>
              <span className="flex-1 min-w-0">
                <span className="block text-xs font-medium text-gray-800 truncate">{f.name}</span>
                <span className="flex flex-wrap gap-1 mt-0.5">
                  {riskChip('Flood', f.floodRisk)}
                  {riskChip('Landslide', f.landslideRisk)}
                </span>
              </span>
            </button>
          ))}
          {features.length > 8 && (
            <div className="text-[10px] text-gray-400 pl-6">+{features.length - 8} more on the map</div>
          )}
        </div>
      </div>
    );
  };

  if (!isOpen) {
    return (
      <Button
        onClick={() => setIsOpen(true)}
        className="fixed top-16 right-4 z-[1000] rounded-full w-14 h-14 shadow-lg hover:shadow-xl transition-shadow"
        size="default"
      >
        <MessageCircle className="w-6 h-6" />
      </Button>
    );
  }

  return (
    <Card className="fixed top-16 right-4 z-[1000] w-80 h-96 shadow-xl">
      <CardHeader className="pb-2">
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Bot className="w-5 h-5 text-blue-600" />
            AI Risk Assistant
          </CardTitle>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setIsOpen(false)}
            className="h-6 w-6 p-0"
          >
            ×
          </Button>
        </div>
      </CardHeader>
      
      <CardContent className="p-0 flex flex-col h-full">
        <ScrollArea className="flex-1 px-4 pb-2">
          <div className="space-y-4">
            {messages.map((message) => (
              <div
                key={message.id}
                className={`flex gap-2 ${message.type === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                {message.type === 'bot' && (
                  <div className="w-6 h-6 rounded-full bg-blue-100 flex items-center justify-center flex-shrink-0 mt-1">
                    <Bot className="w-3 h-3 text-blue-600" />
                  </div>
                )}
                
                <div className={`max-w-[70%] ${message.type === 'user' ? 'order-2' : ''}`}>
                  <div
                    className={`p-2 rounded-lg text-sm ${
                      message.type === 'user'
                        ? 'bg-blue-600 text-white'
                        : 'bg-gray-100 text-gray-800'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{message.content}</div>
                    {renderAction(message.action)}
                  </div>
                  <div className="text-xs text-gray-500 mt-1 px-1">
                    {formatTime(message.timestamp)}
                  </div>
                </div>

                {message.type === 'user' && (
                  <div className="w-6 h-6 rounded-full bg-gray-200 flex items-center justify-center flex-shrink-0 mt-1 order-1">
                    <User className="w-3 h-3 text-gray-600" />
                  </div>
                )}
              </div>
            ))}

            {/* Clickable example prompts — only before the user has asked anything */}
            {messages.length === 1 && !isLoading && (
              <div className="flex flex-wrap gap-1.5 pl-8">
                {EXAMPLE_PROMPTS.map((p) => (
                  <button
                    key={p}
                    onClick={() => handleSendMessage(p)}
                    className="text-xs px-2 py-1 rounded-full border border-blue-200 text-blue-700 bg-blue-50 hover:bg-blue-100 transition-colors"
                  >
                    {p}
                  </button>
                ))}
              </div>
            )}

            {isLoading && (
              <div className="flex gap-2 justify-start">
                <div className="w-6 h-6 rounded-full bg-blue-100 flex items-center justify-center flex-shrink-0 mt-1">
                  <Bot className="w-3 h-3 text-blue-600" />
                </div>
                <div className="bg-gray-100 p-2 rounded-lg text-sm">
                  <div className="flex gap-1">
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '0ms'}}></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '150ms'}}></div>
                    <div className="w-2 h-2 bg-gray-400 rounded-full animate-bounce" style={{animationDelay: '300ms'}}></div>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div ref={messagesEndRef} />
        </ScrollArea>
        
        <Separator />
        
        <div className="p-3">
          <div className="flex gap-2">
            <Input
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="Ask about risk zones..."
              className="flex-1 text-sm"
              disabled={isLoading}
            />
            <Button
              onClick={() => handleSendMessage()}
              disabled={!inputValue.trim() || isLoading}
              size="sm"
              className="px-3"
            >
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  );
};

export default AIChatBox;