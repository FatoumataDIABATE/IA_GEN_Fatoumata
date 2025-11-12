// App.tsx

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { indexedDbService } from './services/indexedDbService';
import { pokemonApiService } from './services/pokemonApiService';
import { Pokemon, TokenBalance, AppMessage, PokemonStatus, PokemonRarity } from './types';
import Button from './components/Button';
import Modal from './components/Modal';
import { PlusCircle, Coins, Sparkles, RefreshCw, XCircle, Gem, Loader2, Award } from 'lucide-react'; // Added Award icon

const GENERATION_COST = 10;
const OWNED_POKEMON_SCORE = 10;
const RESOLD_POKEMON_SCORE = 2;

const rarityOrder: Record<PokemonRarity, number> = {
  [PokemonRarity.F]: 0,
  [PokemonRarity.E]: 1,
  [PokemonRarity.D]: 2,
  [PokemonRarity.C]: 3,
  [PokemonRarity.B]: 4,
  [PokemonRarity.A]: 5,
  [PokemonRarity.S]: 6,
  [PokemonRarity.S_PLUS]: 7,
};

const getRarityResellValue = (rarity: PokemonRarity): number => {
  switch (rarity) {
    case PokemonRarity.F: return 2;
    case PokemonRarity.E: return 3;
    case PokemonRarity.D: return 4;
    case PokemonRarity.C: return 5;
    case PokemonRarity.B: return 7;
    case PokemonRarity.A: return 10;
    case PokemonRarity.S: return 15;
    case PokemonRarity.S_PLUS: return 25;
    default: return 0; // Should not happen
  }
};

const App: React.FC = () => {
  const [pokemons, setPokemons] = useState<Pokemon[]>([]);
  const [tokenBalance, setTokenBalance] = useState<number>(0);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isGeneratingPokemon, setIsGeneratingPokemon] = useState<boolean>(false);
  const [message, setMessage] = useState<AppMessage | null>(null);
  const [sortOrder, setSortOrder] = useState<'dateDesc' | 'rarityAsc' | 'rarityDesc'>('dateDesc');

  // Modal states
  const [isModalOpen, setIsModalOpen] = useState<boolean>(false);
  const [modalTitle, setModalTitle] = useState<string>('');
  const [modalContent, setModalContent] = useState<React.ReactNode>(null);
  const [modalOnConfirm, setModalOnConfirm] = useState<(() => void) | undefined>(undefined);
  const [isModalConfirmLoading, setIsModalConfirmLoading] = useState<boolean>(false);
  const [pokemonToResellId, setPokemonToResellId] = useState<string | null>(null);

  const fetchAppData = useCallback(async () => {
    setIsLoading(true);
    try {
      const fetchedPokemons = await indexedDbService.getPokemons();
      setPokemons(fetchedPokemons); // Initial fetch, sorting will be handled by useMemo
      
      const balance = await indexedDbService.getTokenBalance();
      setTokenBalance(balance.amount);
      setMessage(null);
    } catch (error) {
      console.error("Failed to fetch app data:", error);
      showMessage('error', 'Failed to load app data. Please try again.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAppData();
  }, [fetchAppData]);

  const showMessage = useCallback((type: 'success' | 'error' | 'warning', text: string) => {
    setMessage({ type, text });
    const timer = setTimeout(() => {
      setMessage(null);
    }, 5000); // Message disappears after 5 seconds
    return () => clearTimeout(timer);
  }, []);

  const handleGeneratePokemon = async () => {
    if (tokenBalance < GENERATION_COST) {
      showMessage('warning', `You need ${GENERATION_COST} tokens to generate a Pokémon. Current balance: ${tokenBalance}.`);
      return;
    }

    setIsGeneratingPokemon(true);
    let originalTokenBalance = tokenBalance; // Store original balance for rollback
    
    try {
      // Deduct tokens immediately
      const newBalanceAfterDeduction = originalTokenBalance - GENERATION_COST;
      setTokenBalance(newBalanceAfterDeduction);
      await indexedDbService.updateTokenBalance(newBalanceAfterDeduction);
      
      const newPokemon = await pokemonApiService.generatePokemon();
      await indexedDbService.addPokemon(newPokemon);
      setPokemons((prevPokemons) => [newPokemon, ...prevPokemons]); // Add new pokemon, sorting handled by useMemo
      showMessage('success', `Awesome! You generated a new Pokémon: ${newPokemon.name} (${newPokemon.rarity})!`);
      
    } catch (error) {
      console.error("Error generating Pokémon:", error);
      // Rollback token deduction on failure
      const revertedBalance = originalTokenBalance;
      setTokenBalance(revertedBalance);
      await indexedDbService.updateTokenBalance(revertedBalance);
      showMessage('error', `Failed to generate Pokémon: ${error instanceof Error ? error.message : String(error)}. Tokens refunded.`);
    } finally {
      setIsGeneratingPokemon(false);
    }
  };

  const handleResellConfirmation = (pokemonId: string, pokemonName: string, pokemonRarity: PokemonRarity) => {
    setPokemonToResellId(pokemonId);
    setModalTitle('Resell Pokémon');
    const resellValue = getRarityResellValue(pokemonRarity);
    setModalContent(
      <p className="text-gray-700">
        Are you sure you want to resell <span className="font-semibold text-indigo-700">{pokemonName}</span>?
        You will receive <span className="font-bold text-green-600">{resellValue} tokens</span> back. This action cannot be undone.
      </p>
    );
    setModalOnConfirm(() => async () => {
      setIsModalConfirmLoading(true);
      try {
        const pokemonToResell = pokemons.find(p => p.id === pokemonId);
        if (pokemonToResell) {
          const updatedPokemon = { ...pokemonToResell, status: PokemonStatus.RESOLD };
          await indexedDbService.updatePokemon(updatedPokemon);
          
          const newBalance = tokenBalance + resellValue; // Use dynamic resellValue
          await indexedDbService.updateTokenBalance(newBalance);

          // Update state after DB operations are successful
          setPokemons((prevPokemons) =>
            prevPokemons.map((p) => (p.id === updatedPokemon.id ? updatedPokemon : p)),
          );
          setTokenBalance(newBalance);
          
          showMessage('success', `${pokemonToResell.name} resold successfully! You gained ${resellValue} tokens.`);
        }
      } catch (error) {
        console.error("Error reselling Pokémon:", error);
        showMessage('error', `Failed to resell Pokémon: ${error instanceof Error ? error.message : String(error)}`);
      } finally {
        setIsModalConfirmLoading(false);
        closeModal();
      }
    });
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setPokemonToResellId(null);
    setModalTitle('');
    setModalContent(null);
    setModalOnConfirm(undefined);
    setIsModalConfirmLoading(false);
  };

  const sortedPokemons = useMemo(() => {
    let currentPokemons = [...pokemons]; // Create a copy to avoid mutating state directly
    if (sortOrder === 'dateDesc') {
      return currentPokemons.sort((a, b) => new Date(b.generatedAt).getTime() - new Date(a.generatedAt).getTime());
    } else if (sortOrder === 'rarityAsc') {
      return currentPokemons.sort((a, b) => rarityOrder[a.rarity] - rarityOrder[b.rarity]);
    } else if (sortOrder === 'rarityDesc') {
      return currentPokemons.sort((a, b) => rarityOrder[b.rarity] - rarityOrder[a.rarity]);
    }
    return currentPokemons;
  }, [pokemons, sortOrder]);

  const pokedexScore = useMemo(() => {
    return pokemons.reduce((score, pokemon) => {
      if (pokemon.status === PokemonStatus.OWNED) {
        return score + OWNED_POKEMON_SCORE;
      } else if (pokemon.status === PokemonStatus.RESOLD) {
        return score + RESOLD_POKEMON_SCORE;
      }
      return score;
    }, 0);
  }, [pokemons]);

  // Memoized rarity colors for consistent styling
  const getRarityColor = useCallback((rarity: PokemonRarity) => {
    switch (rarity) {
      case PokemonRarity.F: return 'bg-gray-200 text-gray-800';
      case PokemonRarity.E: return 'bg-gray-300 text-gray-900';
      case PokemonRarity.D: return 'bg-blue-100 text-blue-800';
      case PokemonRarity.C: return 'bg-green-100 text-green-800';
      case PokemonRarity.B: return 'bg-purple-100 text-purple-800';
      case PokemonRarity.A: return 'bg-yellow-100 text-yellow-800';
      case PokemonRarity.S: return 'bg-orange-100 text-orange-800';
      case PokemonRarity.S_PLUS: return 'bg-red-100 text-red-800 font-bold';
      default: return 'bg-gray-100 text-gray-700';
    }
  }, []);

  return (
    <div className="container mx-auto p-4 sm:p-6 lg:p-8">
      <h1 className="text-4xl sm:text-5xl font-extrabold text-center mb-10 text-indigo-800 drop-shadow-md">
        Pokémon Generator Lab
      </h1>

      {message && (
        <div
          className={`p-4 mb-6 rounded-lg shadow-md flex items-center justify-between transition-opacity duration-300 ${
            message.type === 'success' ? 'bg-green-100 text-green-800' :
            message.type === 'error' ? 'bg-red-100 text-red-800' :
            'bg-yellow-100 text-yellow-800'
          }`}
          role="alert"
        >
          <p className="font-medium">{message.text}</p>
          <Button variant="ghost" size="sm" onClick={() => setMessage(null)}>
            <XCircle className="h-5 w-5" />
          </Button>
        </div>
      )}

      {/* Token Balance & Pokedex Score */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-8">
        {/* Token Balance */}
        <div className="bg-yellow-50 p-4 sm:p-6 rounded-xl shadow-md flex items-center justify-between">
          <h2 className="text-xl sm:text-2xl font-bold text-yellow-800 flex items-center gap-3">
            <Gem className="h-7 w-7 text-yellow-600" />
            Your Tokens:
          </h2>
          <span className="text-3xl sm:text-4xl font-extrabold text-yellow-900 leading-none">
            {tokenBalance}
          </span>
        </div>

        {/* Pokedex Score */}
        <div className="bg-purple-50 p-4 sm:p-6 rounded-xl shadow-md flex items-center justify-between">
          <h2 className="text-xl sm:text-2xl font-bold text-purple-800 flex items-center gap-3">
            <Award className="h-7 w-7 text-purple-600" />
            Pokedex Score:
          </h2>
          <span className="text-3xl sm:text-4xl font-extrabold text-purple-900 leading-none">
            {pokedexScore}
          </span>
        </div>
      </div>

      {/* Generate Pokémon Section */}
      <div className="bg-white p-6 sm:p-8 rounded-xl shadow-lg mb-10 text-center">
        <h2 className="text-2xl sm:text-3xl font-bold mb-4 text-gray-900">
          Generate New Pokémon
        </h2>
        <p className="text-gray-600 mb-6">
          Unleash the power of AI to create a unique Pokémon!
          (Cost: <span className="font-semibold text-red-600">{GENERATION_COST} Tokens</span>)
        </p>
        <Button
          onClick={handleGeneratePokemon}
          variant="primary"
          size="lg"
          className="w-full sm:w-auto flex items-center justify-center gap-2"
          disabled={isGeneratingPokemon || isLoading || tokenBalance < GENERATION_COST}
        >
          {isGeneratingPokemon ? (
            <span className="flex items-center">
              <Loader2 className="animate-spin -ml-1 mr-3 h-5 w-5 text-white" />
              Generating...
            </span>
          ) : (
            <>
              <Sparkles className="h-5 w-5" />
              Generate Pokémon
            </>
          )}
        </Button>
      </div>

      {/* Pokémon Collection Header with Sort */}
      <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center mb-8 gap-4 sm:gap-0">
        <h2 className="text-3xl sm:text-4xl font-bold text-gray-900 text-center sm:text-left">Your Collection</h2>
        <div className="flex items-center justify-center sm:justify-end gap-2">
          <label htmlFor="sort-by" className="text-gray-700 font-medium text-lg">Sort by:</label>
          <select
            id="sort-by"
            className="p-2 border border-gray-300 rounded-md shadow-sm focus:ring-indigo-500 focus:border-indigo-500 bg-white"
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as 'dateDesc' | 'rarityAsc' | 'rarityDesc')}
          >
            <option value="dateDesc">Newest First</option>
            <option value="rarityAsc">Rarity: Low to High</option>
            <option value="rarityDesc">Rarity: High to Low</option>
          </select>
        </div>
      </div>

      {/* Pokémon Collection */}
      {isLoading ? (
        <div className="flex justify-center items-center py-12">
          <Loader2 className="animate-spin h-10 w-10 text-indigo-600" />
          <p className="ml-4 text-lg text-gray-600">Loading your Pokémon...</p>
        </div>
      ) : pokemons.length === 0 ? (
        <p className="text-center text-gray-500 text-xl py-12 bg-white rounded-xl shadow-md">
          You haven't generated any Pokémon yet. Start creating above!
        </p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {sortedPokemons.map((pokemon) => (
            <div key={pokemon.id} className="bg-white p-6 rounded-xl shadow-md border border-gray-100 hover:shadow-lg transition-shadow duration-200 flex flex-col">
              <div className="flex-grow">
                <div className="relative w-full h-48 mb-4 rounded-lg overflow-hidden bg-gray-100 flex items-center justify-center">
                  <img
                    src={`data:image/png;base64,${pokemon.imageBase64}`}
                    alt={pokemon.name}
                    className="object-contain w-full h-full"
                    loading="lazy"
                  />
                  {pokemon.status === PokemonStatus.RESOLD && (
                    <div className="absolute inset-0 bg-gray-800 bg-opacity-75 flex items-center justify-center text-white text-lg font-bold">
                      RESOLD
                    </div>
                  )}
                </div>
                <h3 className="text-xl font-semibold mb-2 text-gray-900 flex items-center justify-between">
                  <span>{pokemon.name}</span>
                  <span className={`text-xs px-2 py-1 rounded-full ${getRarityColor(pokemon.rarity)}`}>
                    {pokemon.rarity}
                  </span>
                </h3>
              </div>
              <div className="mt-4 pt-4 border-t border-gray-100 flex justify-between items-center text-sm text-gray-500">
                <span>Generated: {new Date(pokemon.generatedAt).toLocaleDateString()}</span>
                {pokemon.status === PokemonStatus.OWNED ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleResellConfirmation(pokemon.id, pokemon.name, pokemon.rarity)}
                    aria-label={`Resell ${pokemon.name} for ${getRarityResellValue(pokemon.rarity)} tokens`}
                  >
                    <Coins className="h-4 w-4 mr-1" /> Resell (+{getRarityResellValue(pokemon.rarity)})
                  </Button>
                ) : (
                  <span className="text-red-500 flex items-center gap-1">
                    <RefreshCw className="h-4 w-4" /> Resold
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        isOpen={isModalOpen}
        onClose={closeModal}
        title={modalTitle}
        onConfirm={modalOnConfirm}
        confirmButtonText="Resell"
        cancelButtonText="Cancel"
        confirmButtonVariant="primary"
        isLoading={isModalConfirmLoading}
      >
        {modalContent}
      </Modal>
    </div>
  );
};

export default App;