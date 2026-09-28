import { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Typography,
  List,
  ListItem,
  ListItemText,
  ListItemSecondaryAction,
  IconButton,
} from '@mui/material';
import DeleteIcon from '@mui/icons-material/Delete';

export function DictionaryManagementSection(): React.JSX.Element {
  const [words, setWords] = useState<string[]>([]);

  const loadWords = useCallback(async () => {
    const list = await window.electronAPI?.spellcheckSettings?.listDictionaryWords();
    setWords(list ?? []);
  }, []);

  useEffect(() => {
    void loadWords();
    const unsubscribe = window.electronAPI?.spellcheckSettings?.onDictionaryChanged(() => {
      void loadWords();
    });
    return () => unsubscribe?.();
  }, [loadWords]);

  const handleRemove = async (word: string): Promise<void> => {
    await window.electronAPI?.spellcheckSettings?.removeWordFromDictionary(word);
    void loadWords();
  };

  return (
    <Box>
      <Typography
        variant="subtitle2"
        sx={{
          mb: 1,
        }}
      >
        Custom Dictionary
      </Typography>
      {words.length === 0 ? (
        <Typography
          variant="body2"
          sx={{
            color: 'text.secondary',
          }}
        >
          No words have been added to the dictionary yet.
        </Typography>
      ) : (
        <List dense disablePadding>
          {words.map((word) => (
            <ListItem key={word} disableGutters>
              <ListItemText primary={word} />
              <ListItemSecondaryAction>
                <IconButton
                  edge="end"
                  size="small"
                  aria-label={`Remove ${word}`}
                  onClick={() => void handleRemove(word)}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </ListItemSecondaryAction>
            </ListItem>
          ))}
        </List>
      )}
    </Box>
  );
}
